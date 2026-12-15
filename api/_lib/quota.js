// Turns the assistant off by itself while the Gemini free quota is used up, and back on
// when the quota returns, with nobody watching.
//
// When every model answers 429 (quota used up), the time it comes back is worked out
// from Google's error and saved. Until then the chat refuses questions without calling
// Gemini, and /api/status tells the website, which hides the mic and the chat button.
// After that time the next question simply tries Gemini again; if the quota is still
// gone, it is paused again.
//
// The pause is saved in MongoDB Atlas when MONGODB_URI is set, so every server instance
// knows; otherwise, or when Atlas is slow, each instance remembers it in memory. It is
// kept per API key (as a hash), so a different key used for testing never pauses the site.
import { createHash } from 'node:crypto'
import { ApiError } from '@google/genai'
import { statusCollection } from './atlas.js'

const ATLAS_TIMEOUT_MS = 1500
const SECOND = 1000
const MINUTE = 60 * SECOND
const CACHE_MS = 30 * SECOND // how long an instance trusts what it last read from Atlas

export const isQuotaError = (error) => error instanceof ApiError && error.status === 429

// Free-tier daily quotas reset at midnight Pacific time.
export function nextPacificMidnight(now = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  )
  const sinceMidnight = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * SECOND + (now % SECOND)
  return now - sinceMidnight + 24 * 60 * MINUTE
}

/**
 * When a 429 from Gemini should end, from the details Google sends with it: a daily
 * quota lasts until the next reset, otherwise the suggested retry delay (a per-minute
 * quota), or a minute when the error says neither.
 */
export function quotaReturnsAt(error, now = Date.now()) {
  const details = String(error?.message ?? '')
  if (/PerDay/i.test(details)) return nextPacificMidnight(now) + MINUTE
  const retry = details.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/)
  const wait = retry ? Number(retry[1]) * SECOND : MINUTE
  return now + Math.min(Math.max(wait, 10 * SECOND), 60 * MINUTE)
}

const keyId = () => createHash('sha256').update(`gemini:${process.env.GEMINI_API_KEY}`).digest('hex').slice(0, 16)

let known = { until: 0, readAt: 0 } // this instance's copy of the pause

function withTimeout(promise) {
  let timer
  const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), ATLAS_TIMEOUT_MS)))
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** When the assistant is paused until (a time in ms), or 0 when it is available. */
export async function pausedUntil(now = Date.now()) {
  if (process.env.MONGODB_URI && now - known.readAt > CACHE_MS) {
    try {
      const saved = await withTimeout(statusCollection().findOne({ _id: keyId() }, { maxTimeMS: ATLAS_TIMEOUT_MS }))
      known = { until: saved?.pausedUntil?.getTime() ?? 0, readAt: now }
    } catch (error) {
      console.warn('quota: reading the pause from memory,', error.message)
    }
  }
  return known.until > now ? known.until : 0
}

/** Saves that the quota is used up until `until` (ms). */
export async function pause(until) {
  console.warn(`quota: Gemini quota used up; the assistant is off until ${new Date(until).toISOString()}`)
  known = { until, readAt: Date.now() }
  if (!process.env.MONGODB_URI) return
  try {
    await withTimeout(
      statusCollection().updateOne(
        { _id: keyId() },
        // Atlas deletes the record a day after the pause ends (TTL index on expiresAt).
        { $set: { pausedUntil: new Date(until), expiresAt: new Date(until + 24 * 60 * MINUTE) } },
        { upsert: true },
      ),
    )
  } catch (error) {
    console.warn('quota: could not save the pause to Atlas,', error.message)
  }
}

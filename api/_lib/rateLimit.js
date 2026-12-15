// How many questions a visitor may ask, so nobody can talk endlessly or use up the
// Gemini free tier for everyone else.
//
// A recruiter usually asks five to ten questions about a portfolio. The limits leave
// room for that, a follow-up visit and a voice conversation, and stop scripts and spam.
//
// Visitors are told apart by IP address, kept only as a hash. Counts live in MongoDB
// Atlas when MONGODB_URI is set, so every server instance shares them. Without Atlas,
// or when it doesn't answer quickly, each instance counts in memory: less exact, since
// Vercel runs several, but never blocks a visitor because the database is down.
//
// Set CHAT_RATE_LIMIT=off to switch it off (the eval does), and CHAT_DAILY_LIMIT to change
// how many questions everyone together may ask per day.
import { createHash } from 'node:crypto'
import { profile } from '../../src/data/profile.js'
import { rateLimitCollection } from './atlas.js'

const MINUTE = 60_000
const ATLAS_TIMEOUT_MS = 1500

const LIMITS = [
  { name: 'burst', max: 12, windowMs: 10 * MINUTE, perVisitor: true },
  { name: 'day', max: 40, windowMs: 24 * 60 * MINUTE, perVisitor: true },
  { name: 'everyone', max: Number(process.env.CHAT_DAILY_LIMIT) || 1000, windowMs: 24 * 60 * MINUTE },
]

const minutes = (ms) => Math.max(1, Math.ceil(ms / MINUTE))
const MESSAGES = {
  burst: (wait) =>
    `You've asked a lot in a short time, so let's take a breather. You can ask me again in about ${minutes(wait)} minutes, or email me at ${profile.email}.`,
  day: () => `That's all the questions I can answer for you today. Come back tomorrow, or email me at ${profile.email}.`,
  everyone: () =>
    `I've talked to a lot of visitors today and need a rest. Please come back tomorrow, or email me at ${profile.email}.`,
}

// Vercel puts the visitor's real address first in x-forwarded-for, replacing whatever
// the browser sent, so it can't be faked. The address itself is never stored.
function visitorId(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown'
  return createHash('sha256').update(`portfolio-chat:${ip}`).digest('hex').slice(0, 24)
}

const memory = new Map() // key → { count, resetAt }

function countInMemory(key, resetAt, now) {
  for (const [k, entry] of memory) if (entry.resetAt <= now) memory.delete(k)
  const entry = memory.get(key) ?? { count: 0, resetAt }
  entry.count++
  memory.set(key, entry)
  return entry.count
}

async function countInAtlas(key, resetAt) {
  const counted = await rateLimitCollection().findOneAndUpdate(
    { _id: key },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(resetAt) } },
    { upsert: true, returnDocument: 'after', maxTimeMS: ATLAS_TIMEOUT_MS },
  )
  return counted.count
}

async function count(key, resetAt, now) {
  if (!process.env.MONGODB_URI) return countInMemory(key, resetAt, now)
  let timer
  const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), ATLAS_TIMEOUT_MS)))
  try {
    return await Promise.race([countInAtlas(key, resetAt), timeout])
  } catch (error) {
    console.warn('rate limit: counting in memory,', error.message)
    return countInMemory(key, resetAt, now)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Counts this question against the limits. Returns { allowed, remaining } where
 * remaining is how many more this visitor may ask for now, and a message to show when
 * the question isn't allowed.
 */
export async function checkRateLimit(request) {
  if (process.env.CHAT_RATE_LIMIT === 'off') return { allowed: true, remaining: Infinity }
  const visitor = visitorId(request)
  const now = Date.now()
  const windows = LIMITS.map((limit) => {
    const start = Math.floor(now / limit.windowMs) * limit.windowMs // fixed windows: simple, and fine at this scale
    const owner = limit.perVisitor ? visitor : 'all'
    return { limit, key: `${owner}:${limit.name}:${start}`, resetAt: start + limit.windowMs }
  })
  const counts = await Promise.all(windows.map((w) => count(w.key, w.resetAt, now)))

  let remaining = Infinity
  for (const [i, { limit, resetAt }] of windows.entries()) {
    if (counts[i] > limit.max) {
      console.warn(`rate limit: ${limit.name} limit reached`)
      return { allowed: false, remaining: 0, message: MESSAGES[limit.name](resetAt - now) }
    }
    if (limit.perVisitor) remaining = Math.min(remaining, limit.max - counts[i])
  }
  return { allowed: true, remaining }
}

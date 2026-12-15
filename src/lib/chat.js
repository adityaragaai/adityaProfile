export const MAX_QUESTION_CHARS = 500 // same limit as api/chat.js

// Sends the conversation to /api/chat and yields its events as they arrive:
// { type: 'text' | 'done' | 'error', ... }. See api/chat.js for the format.
// With voice, the answer comes short and without links, for reading aloud.
// `hindi` says the device has a Hindi voice, so a Hindi or Hinglish speaker can be
// answered in Devanagari, which that voice reads naturally.
export async function* streamChat(messages, signal, { voice = false, hindi = false } = {}) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, ...(voice && { voice: true, ...(hindi && { hindi: true }) }) }),
    signal,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    yield {
      type: 'error',
      message: error?.message ?? "I'm not available right now. Please try again later.",
      limited: Boolean(error?.limited),
      paused: Boolean(error?.paused),
      until: error?.until,
    }
    return
  }

  // A network chunk can end in the middle of a line, so keep the unfinished part for later.
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += value
    const complete = buffer.split('\n')
    buffer = complete.pop()
    for (const line of complete) if (line) yield JSON.parse(line)
  }
}

/**
 * Whether AI Aditya can answer now: { available: true }, or { available: false, until }
 * while the Gemini quota is used up. If the check itself fails, it says available, and a
 * question will tell for sure.
 */
export async function fetchStatus() {
  try {
    const response = await fetch('/api/status', { cache: 'no-store' })
    const status = response.ok ? await response.json() : null
    return status?.available === false ? { available: false, until: Date.parse(status.until) || 0 } : { available: true }
  } catch {
    return { available: true }
  }
}

// Gemini 3.5 Flash-Lite paid-tier prices in dollars per million tokens, for the
// development-only cost line. The free tier costs nothing.
const PRICES = { input: 0.3, cached: 0.03, output: 2.5 }

export function estimateCost(usage) {
  return Object.entries(PRICES).reduce((sum, [kind, price]) => sum + (usage[kind] * price) / 1_000_000, 0)
}

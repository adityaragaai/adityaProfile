export const MAX_QUESTION_CHARS = 500 // same limit as api/chat.js

// Sends the conversation to /api/chat and yields its events as they arrive:
// { type: 'text' | 'done' | 'error', ... }. See api/chat.js for the format.
// With voice, the answer comes short and without links, for reading aloud.
export async function* streamChat(messages, signal, { voice = false } = {}) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, ...(voice && { voice: true }) }),
    signal,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    yield {
      type: 'error',
      message: error?.message ?? "I'm not available right now. Please try again later.",
      limited: Boolean(error?.limited),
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

// Gemini 3.5 Flash-Lite paid-tier prices in dollars per million tokens, for the
// development-only cost line. The free tier costs nothing.
const PRICES = { input: 0.3, cached: 0.03, output: 2.5 }

export function estimateCost(usage) {
  return Object.entries(PRICES).reduce((sum, [kind, price]) => sum + (usage[kind] * price) / 1_000_000, 0)
}

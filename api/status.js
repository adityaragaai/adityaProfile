// GET /api/status: whether AI Aditya can answer right now.
//   {"available":true}
//   {"available":false,"until":"2026-12-16T08:01:00.000Z"}   the Gemini quota is used up
// The website asks on load and now and then, and hides the chat and the mic while it's
// unavailable; see _lib/quota.js. Never calls Gemini, so asking costs no quota.
import { pausedUntil } from './_lib/quota.js'

export async function GET() {
  const until = await pausedUntil()
  return Response.json(until ? { available: false, until: new Date(until).toISOString() } : { available: true }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}

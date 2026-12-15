// POST /api/chat: answers a visitor's question about Aditya with Gemini.
//
// The browser sends {"messages":[{"role":"user","content":"..."}, ...], "voice":true, "hindi":true},
// where voice (optional) asks for a short answer that is read aloud, and hindi (optional,
// with voice) says the device has a Hindi voice, so Hindi speakers get Devanagari.
//
// Runs on the server because the API key must never reach the browser. The reply is
// streamed as newline-delimited JSON, one event per line:
//   {"type":"text","text":"..."}                   a piece of the answer
//   {"type":"done","declined":false,"links":[],"usage":{},"sources":[],"search":"atlas"}
//                                                  the answer is complete; links are its
//                                                  sources to show, sources what it was given
//   {"type":"error","message":"..."}               something failed; safe to show
// A visitor over their question limit gets status 429 and an error with "limited":true.
// While the Gemini quota is used up, every question gets status 503 and an error with
// "paused":true and "until" (when it should be back); see _lib/quota.js.
// "remaining" in done says how many more questions they may ask for now.
import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai'
import { buildDocuments, citedSources, experienceSummary, formatDocuments } from './_lib/knowledge.js'
import { HINDI_VOICE_INSTRUCTIONS, INSTRUCTIONS, VOICE_INSTRUCTIONS } from './_lib/prompt.js'
import { checkRateLimit } from './_lib/rateLimit.js'
import { isQuotaError, pause, pausedUntil, quotaReturnsAt } from './_lib/quota.js'
import { profile } from '../src/data/profile.js'
import { retrieve } from './_lib/retrieval.js'
import { linkFixer } from './_lib/links.js'

// Tried in order: the second answers when the first is overloaded or out of quota.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
const MAX_OUTPUT_TOKENS = 4000 // includes the model's thinking, so not just the visible answer
const MAX_QUESTION_CHARS = 500
const MAX_MESSAGE_CHARS = 4000 // past answers are resent by the browser, so cap those too
const MAX_HISTORY = 10

const DOCUMENTS = buildDocuments()
const fixLinks = linkFixer(formatDocuments(DOCUMENTS))
// "rag" sends only the documents that match the question; "all" sends every document,
// as before RAG. Set CHAT_CONTEXT=all to compare the two with the eval.
const CONTEXT = process.env.CHAT_CONTEXT === 'all' ? 'all' : 'rag'

const jsonError = (status, message) => Response.json({ type: 'error', message }, { status })

const PAUSED = `I've used up my free AI quota for now, so I'm taking a short break and will be back by myself. Meanwhile, email me at ${profile.email}.`
const pausedError = (until) =>
  Response.json({ type: 'error', message: PAUSED, paused: true, until: new Date(until).toISOString() }, { status: 503 })

// Every model said its quota is used up. Carries when the first of them should be back.
class QuotaUsedUp extends Error {
  constructor(until) {
    super('Gemini quota used up')
    this.until = until
  }
}

// The browser sends the whole conversation, because the API remembers nothing between
// calls. Returns a clean message list, or null when the request isn't a valid one.
function readMessages(body) {
  if (!Array.isArray(body?.messages)) return null
  const recent = body.messages.slice(-MAX_HISTORY)
  while (recent[0]?.role === 'assistant') recent.shift() // must open with the visitor

  const messages = []
  for (const message of recent) {
    const { role, content } = message ?? {}
    if (role !== 'user' && role !== 'assistant') return null
    if (typeof content !== 'string' || !content.trim()) return null
    if (role === 'user' && content.length > MAX_QUESTION_CHARS) return null
    messages.push({ role, content: content.trim().slice(0, MAX_MESSAGE_CHARS) })
  }
  return messages.at(-1)?.role === 'user' ? messages : null
}

function friendlyError(error) {
  if (error instanceof ApiError && error.status === 429) {
    return "I'm getting too many questions right now. Please try again in a minute."
  }
  return "I'm not available right now. Please try again later."
}

// Gemini calls the assistant "model" and wraps text in parts.
const toGemini = ({ role, content }) => ({ role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }] })

// The documents to answer from, and how they were found. If the search fails, every
// document is sent instead: a slower, costlier answer beats no answer.
async function chooseDocuments(ai, messages, abortSignal) {
  if (CONTEXT === 'all') return { documents: DOCUMENTS, search: 'none' }
  try {
    const { documents, vectorStore } = await retrieve(ai, messages, DOCUMENTS, abortSignal)
    return { documents, search: vectorStore }
  } catch (error) {
    if (abortSignal.aborted) throw error
    console.warn('chat: document search failed, sending every document', error.message)
    return { documents: DOCUMENTS, search: 'failed' }
  }
}

// Starts the answer with the first model that responds. The first chunk is awaited here,
// because an overloaded or out-of-quota model sometimes fails only once it starts
// streaming, and then the next model can still take over.
async function startAnswer(ai, messages, documents, { voice, hindi }, abortSignal) {
  const quotaBack = [] // when each out-of-quota model gets its quota back
  for (const model of MODELS) {
    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents: messages.map(toGemini),
        config: {
          // Voice rules go last, after the documents, where the model weighs them most.
          systemInstruction: [
            INSTRUCTIONS,
            formatDocuments(documents),
            ...(voice ? [VOICE_INSTRUCTIONS] : []),
            ...(hindi ? [HINDI_VOICE_INSTRUCTIONS] : []),
          ].join('\n\n'),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          // MINIMAL answers about twice as fast. It sometimes misspells the email, which
          // fixLinks corrects, but its answers are a little less careful (see evals/), so
          // it is kept for voice, where waiting is felt most.
          thinkingConfig: { thinkingLevel: voice ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW },
          abortSignal,
        },
      })
      const chunks = stream[Symbol.asyncIterator]()
      const first = await chunks.next()
      return (async function* () {
        if (first.done) return
        yield first.value
        for (let next = await chunks.next(); !next.done; next = await chunks.next()) yield next.value
      })()
    } catch (error) {
      if (isQuotaError(error)) quotaBack.push(quotaReturnsAt(error))
      if (quotaBack.length === MODELS.length) throw new QuotaUsedUp(Math.min(...quotaBack))
      const busy = error instanceof ApiError && (error.status === 429 || error.status >= 500)
      if (!busy || model === MODELS.at(-1)) throw error
      console.warn(`chat: ${model} is busy (${error.status}), trying the next model`)
    }
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => null)
  const messages = readMessages(body)
  const voice = body?.voice === true // answer for reading aloud: shorter, no lists or URLs
  const hindi = voice && body?.hindi === true
  if (!messages) return jsonError(400, `Please send a question of up to ${MAX_QUESTION_CHARS} characters.`)

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('chat: GEMINI_API_KEY is not set')
    return jsonError(500, friendlyError())
  }

  // While the quota is used up, don't spend a request finding that out again.
  const paused = await pausedUntil()
  if (paused) return pausedError(paused)

  const limit = await checkRateLimit(request)
  if (!limit.allowed) return Response.json({ type: 'error', message: limit.message, limited: true }, { status: 429 })

  const upstream = new AbortController()
  const encoder = new TextEncoder()
  const events = new ReadableStream({
    async start(controller) {
      const send = (event) => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      try {
        const ai = new GoogleGenAI({ apiKey })
        const found = await chooseDocuments(ai, messages, upstream.signal)
        // Today's date and how long each role lasted go with every question: a question
        // about total experience needs every job, which search alone may not find.
        const documents = [experienceSummary(), ...found.documents]
        const { search } = found
        const stream = await startAnswer(ai, messages, documents, { voice, hindi }, upstream.signal)

        let finishReason
        let usage = {}
        // Text is sent a whole word at a time, so a link is never split across two
        // pieces and can be checked before the visitor sees it.
        let unsent = ''
        let answer = ''
        const sendText = (text) => {
          if (!text) return
          const fixed = fixLinks(text)
          answer += fixed
          send({ type: 'text', text: fixed })
        }
        for await (const chunk of stream) {
          unsent += chunk.text ?? ''
          const lastSpace = unsent.search(/\s\S*$/)
          if (lastSpace >= 0) {
            sendText(unsent.slice(0, lastSpace + 1))
            unsent = unsent.slice(lastSpace + 1)
          }
          // Set when a safety filter blocks the question itself, before any answer.
          finishReason = chunk.promptFeedback?.blockReason ?? chunk.candidates?.[0]?.finishReason ?? finishReason
          usage = chunk.usageMetadata ?? usage
        }
        sendText(unsent)
        if (!finishReason) throw new Error('Gemini ended the reply without a finish reason')

        const cached = usage.cachedContentTokenCount ?? 0
        send({
          type: 'done',
          declined: finishReason !== 'STOP' && finishReason !== 'MAX_TOKENS',
          links: citedSources(answer, documents),
          usage: {
            input: (usage.promptTokenCount ?? 0) - cached,
            cached,
            output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0), // thinking is billed as output
          },
          sources: documents.map((doc) => ({ id: doc.id })),
          ...(Number.isFinite(limit.remaining) && { remaining: limit.remaining }),
          search,
        })
        controller.close()
      } catch (error) {
        if (upstream.signal.aborted) return // the visitor left; nobody to tell
        if (error instanceof QuotaUsedUp) {
          await pause(error.until)
          send({ type: 'error', message: PAUSED, paused: true, until: new Date(error.until).toISOString() })
          return controller.close()
        }
        console.error('chat: failed', error)
        send({ type: 'error', message: friendlyError(error) })
        controller.close()
      }
    },
    cancel() {
      upstream.abort() // stop paying for an answer nobody is reading
    },
  })

  return new Response(events, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

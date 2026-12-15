// POST /api/chat: answers a visitor's question about Aditya with Gemini.
//
// Runs on the server because the API key must never reach the browser. The reply is
// streamed as newline-delimited JSON, one event per line:
//   {"type":"text","text":"..."}                   a piece of the answer
//   {"type":"done","declined":false,"usage":{},"sources":[]}   the answer is complete
//   {"type":"error","message":"..."}               something failed; safe to show
import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai'
import { buildDocuments, formatDocuments } from './_lib/knowledge.js'
import { INSTRUCTIONS } from './_lib/prompt.js'
import { retrieve } from './_lib/retrieval.js'

// Tried in order: the second answers when the first is overloaded or out of quota.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
const MAX_OUTPUT_TOKENS = 4000 // includes the model's thinking, so not just the visible answer
const MAX_QUESTION_CHARS = 500
const MAX_MESSAGE_CHARS = 4000 // past answers are resent by the browser, so cap those too
const MAX_HISTORY = 10

const DOCUMENTS = buildDocuments()
// "rag" sends only the documents that match the question; "all" sends every document,
// as before RAG. Set CHAT_CONTEXT=all to compare the two with the eval.
const CONTEXT = process.env.CHAT_CONTEXT === 'all' ? 'all' : 'rag'

const jsonError = (status, message) => Response.json({ type: 'error', message }, { status })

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
    return 'Too many questions right now. Please try again in a minute.'
  }
  return 'The assistant is unavailable right now. Please try again later.'
}

// Gemini calls the assistant "model" and wraps text in parts.
const toGemini = ({ role, content }) => ({ role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }] })

// The documents to answer from. If the search fails, every document is sent instead:
// a slower, costlier answer beats no answer.
async function chooseDocuments(ai, messages, abortSignal) {
  if (CONTEXT === 'all') return DOCUMENTS
  try {
    return await retrieve(ai, messages, DOCUMENTS, abortSignal)
  } catch (error) {
    if (abortSignal.aborted) throw error
    console.warn('chat: document search failed, sending every document', error.message)
    return DOCUMENTS
  }
}

async function startAnswer(ai, messages, documents, abortSignal) {
  for (const model of MODELS) {
    try {
      return await ai.models.generateContentStream({
        model,
        contents: messages.map(toGemini),
        config: {
          systemInstruction: `${INSTRUCTIONS}\n\n${formatDocuments(documents)}`,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          // MINIMAL answers twice as fast but sometimes misspells the email (see evals/).
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal,
        },
      })
    } catch (error) {
      const busy = error instanceof ApiError && (error.status === 429 || error.status >= 500)
      if (!busy || model === MODELS.at(-1)) throw error
      console.warn(`chat: ${model} is busy (${error.status}), trying the next model`)
    }
  }
}

export async function POST(request) {
  const messages = readMessages(await request.json().catch(() => null))
  if (!messages) return jsonError(400, `Please send a question of up to ${MAX_QUESTION_CHARS} characters.`)

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('chat: GEMINI_API_KEY is not set')
    return jsonError(500, friendlyError())
  }

  const upstream = new AbortController()
  const encoder = new TextEncoder()
  const events = new ReadableStream({
    async start(controller) {
      const send = (event) => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      try {
        const ai = new GoogleGenAI({ apiKey })
        const documents = await chooseDocuments(ai, messages, upstream.signal)
        const stream = await startAnswer(ai, messages, documents, upstream.signal)

        let finishReason
        let usage = {}
        for await (const chunk of stream) {
          if (chunk.text) send({ type: 'text', text: chunk.text })
          // Set when a safety filter blocks the question itself, before any answer.
          finishReason = chunk.promptFeedback?.blockReason ?? chunk.candidates?.[0]?.finishReason ?? finishReason
          usage = chunk.usageMetadata ?? usage
        }
        if (!finishReason) throw new Error('Gemini ended the reply without a finish reason')

        const cached = usage.cachedContentTokenCount ?? 0
        send({
          type: 'done',
          declined: finishReason !== 'STOP' && finishReason !== 'MAX_TOKENS',
          usage: {
            input: (usage.promptTokenCount ?? 0) - cached,
            cached,
            output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0), // thinking is billed as output
          },
          sources: documents.map((doc) => ({ id: doc.id, score: doc.score ?? null })),
        })
        controller.close()
      } catch (error) {
        if (upstream.signal.aborted) return // the visitor left; nobody to tell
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

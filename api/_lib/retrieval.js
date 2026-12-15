// RAG retrieval: picks the documents that best match a question, so the prompt carries
// those instead of the whole portfolio.
//
// 1. Ahead of time, `npm run embed` turns every document into an embedding: a list of
//    768 numbers that places its meaning in space. They are saved in embeddings.json.
// 2. For each question, the question is embedded the same way.
// 3. Documents whose embeddings point the same way as the question's are the most
//    similar in meaning. The top few go into the prompt.
import { createHash } from 'node:crypto'
import index from './embeddings.json' with { type: 'json' }

export const EMBEDDING_MODEL = 'gemini-embedding-2'
export const DIMENSIONS = 768
const TOP_K = 5
const SEARCH_TIMEOUT_MS = 5000 // the chat falls back to every document after this
// Sent with every question: the bot needs the email and availability to answer at all.
const ALWAYS_INCLUDED = ['profile', 'contact']

// gemini-embedding-2 is told what each text is through a prefix: documents and
// questions use different ones, so a question lands near the documents that answer it.
export const documentInput = (doc) => `title: ${doc.title} | text: ${doc.text}`
const questionInput = (text) => `task: question answering | query: ${text}`

// Changes whenever a document's text changes, so an outdated embedding is noticed.
export const fingerprint = (doc) => createHash('sha256').update(documentInput(doc)).digest('hex').slice(0, 16)

export async function embed(ai, text, abortSignal) {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: { outputDimensionality: DIMENSIONS, abortSignal },
  })
  return response.embeddings[0].values
}

// Gemini returns vectors of length 1, so their dot product is the cosine similarity:
// 1 for the same meaning, around 0 for unrelated text.
const similarity = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0)

// A follow-up such as "tell me more about the second one" means nothing on its own, so
// the search also reads the previous answer and question.
const searchText = (messages) =>
  messages
    .slice(-3)
    .map((m) => m.content)
    .join('\n')
    .slice(-2000)

// Returns the documents to send with this conversation, best match first, each with
// its similarity score. Documents without an up-to-date embedding are always included,
// so editing the data never hides it from the bot; run `npm run embed` to fix them.
export async function retrieve(ai, messages, documents, abortSignal) {
  const signal = AbortSignal.any([abortSignal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)].filter(Boolean))
  const question = await embed(ai, questionInput(searchText(messages)), signal)
  const pinned = []
  const ranked = []
  for (const doc of documents) {
    const stored = index.documents[doc.id]
    if (ALWAYS_INCLUDED.includes(doc.id)) pinned.push({ ...doc, score: null })
    else if (stored?.fingerprint !== fingerprint(doc)) {
      console.warn(`retrieval: ${doc.id} has no up-to-date embedding; run npm run embed`)
      pinned.push({ ...doc, score: null })
    } else ranked.push({ ...doc, score: similarity(question, stored.vector) })
  }
  ranked.sort((a, b) => b.score - a.score)
  return [...pinned, ...ranked.slice(0, TOP_K)]
}

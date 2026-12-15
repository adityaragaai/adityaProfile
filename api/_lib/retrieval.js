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
import { vectorSearch, warmUpAtlas } from './atlas.js'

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

// Keyword search (BM25), the classic search-engine score. Vector search knows that
// "test suite" is close to "testing" but can miss exact names like "GSAP" or "L1";
// keyword search is the opposite. A document scores higher the more often it uses a
// question word, and rare words count for more than common ones.
const STOP_WORDS = new Set(
  'a an and any are as at be by can did do does for from has have how i in is it its me my of on or the their them they this to was what when where which who why with you your aditya gupta'.split(' '),
)
// Crude stemming, so "tests", "tested" and "testing" all count as "test".
const stem = (word) => (word.length > 4 ? word.replace(/(ing|ed|es|s)$/, '') : word)
const tokenize = (text) =>
  (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !STOP_WORDS.has(word)).map(stem)
const K1 = 1.2 // how quickly repeating a word stops adding to the score
const B = 0.75 // how much long documents are penalised for having more words

const keywordIndexes = new WeakMap()
function keywordIndex(documents) {
  if (keywordIndexes.has(documents)) return keywordIndexes.get(documents)
  const docs = documents.map((doc) => {
    const words = tokenize(`${doc.title} ${doc.text}`)
    const counts = new Map()
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
    return { id: doc.id, length: words.length, counts }
  })
  const averageLength = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length
  const documentsWith = new Map()
  for (const doc of docs) for (const word of doc.counts.keys()) documentsWith.set(word, (documentsWith.get(word) ?? 0) + 1)

  const search = (query) => {
    const scores = new Map()
    for (const word of new Set(tokenize(query))) {
      const n = documentsWith.get(word)
      if (!n) continue
      const rarity = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))
      for (const doc of docs) {
        const count = doc.counts.get(word)
        if (!count) continue
        const weight = (count * (K1 + 1)) / (count + K1 * (1 - B + (B * doc.length) / averageLength))
        scores.set(doc.id, (scores.get(doc.id) ?? 0) + rarity * weight)
      }
    }
    return scores
  }
  keywordIndexes.set(documents, search)
  return search
}

// Reciprocal rank fusion: merges rankings by position, not score, because a cosine of
// 0.7 and a BM25 score of 7 can't be compared. Ranking first in either list counts for
// a lot; appearing in both counts for more.
const RRF_K = 60
function fuse(rankings) {
  const scores = new Map()
  for (const ranking of rankings) {
    ranking.forEach((id, position) => scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + position + 1)))
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1])
}

// A follow-up such as "tell me more about the second one" means nothing on its own, so
// the search also reads the previous answer and question.
const searchText = (messages) =>
  messages
    .slice(-3)
    .map((m) => m.content)
    .join('\n')
    .slice(-2000)

// Nearest documents first, by comparing the question's vector with each saved one.
export function localVectorRanking(questionVector, documents) {
  return documents
    .map((doc) => [doc.id, similarity(questionVector, index.documents[doc.id].vector)])
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
}

// The same ranking from Atlas Vector Search. Returns null, so the caller falls back to
// the local ranking, if Atlas fails or holds different embeddings from embeddings.json.
async function atlasVectorRanking(questionVector, documents, signal) {
  let stopWaiting
  try {
    const search = vectorSearch(questionVector, documents.length + ALWAYS_INCLUDED.length)
    search.catch(() => {}) // if we stop waiting, a late failure must not crash the server
    signal.throwIfAborted()
    const aborted = new Promise((_, reject) => {
      stopWaiting = () => reject(signal.reason)
      signal.addEventListener('abort', stopWaiting, { once: true })
    })
    const results = await Promise.race([search, aborted])
    const current = new Map(documents.map((doc) => [doc.id, index.documents[doc.id].fingerprint]))
    const ranking = results.filter((r) => current.has(r._id))
    if (ranking.length !== documents.length || ranking.some((r) => r.fingerprint !== current.get(r._id))) {
      console.warn('retrieval: Atlas is out of date; run npm run embed')
      return null
    }
    return ranking.map((r) => r._id)
  } catch (error) {
    if (signal.aborted && !signal.reason?.name?.includes('Timeout')) throw error // the visitor left
    console.warn('retrieval: Atlas search failed, comparing vectors locally:', error.message)
    return null
  } finally {
    signal.removeEventListener('abort', stopWaiting)
  }
}

// Merges a vector ranking with keyword search. Exported for experiments.
export function rankDocuments(vector, query, documents) {
  const keyword = [...keywordIndex(documents)(query).entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  return { vector, keyword, hybrid: fuse([vector, keyword]).map(([id]) => id) }
}

// Picks the documents to send with this conversation: the always-included ones, then the
// best matches from hybrid search. Documents without an up-to-date embedding are always
// included, so editing the data never hides it from the bot; run `npm run embed` to fix
// them. Also says where the vector search ran: "atlas" or "local".
export async function retrieve(ai, messages, documents, abortSignal) {
  const signal = AbortSignal.any([abortSignal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)].filter(Boolean))
  const query = searchText(messages)
  if (process.env.MONGODB_URI) warmUpAtlas()
  const questionVector = await embed(ai, questionInput(query), signal)

  const pinned = []
  const searchable = []
  for (const doc of documents) {
    if (ALWAYS_INCLUDED.includes(doc.id)) pinned.push(doc)
    else if (index.documents[doc.id]?.fingerprint !== fingerprint(doc)) {
      console.warn(`retrieval: ${doc.id} has no up-to-date embedding; run npm run embed`)
      pinned.push(doc)
    } else searchable.push(doc)
  }

  const fromAtlas = process.env.MONGODB_URI ? await atlasVectorRanking(questionVector, searchable, signal) : null
  const vector = fromAtlas ?? localVectorRanking(questionVector, searchable)
  const { hybrid } = rankDocuments(vector, query, searchable)
  const byId = new Map(searchable.map((doc) => [doc.id, doc]))
  return {
    documents: [...pinned, ...hybrid.slice(0, TOP_K).map((id) => byId.get(id))],
    vectorStore: fromAtlas ? 'atlas' : 'local',
  }
}

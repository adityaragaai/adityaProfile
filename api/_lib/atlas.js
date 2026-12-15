// MongoDB Atlas as the vector database. Each portfolio document is stored with its
// embedding, and Atlas Vector Search finds the ones nearest a question's embedding.
//
// Also keeps the question counts for rate limiting, and whether the Gemini quota is used up.
//
// Used only when MONGODB_URI is set. Without it, or when Atlas fails, retrieval.js
// compares vectors itself from embeddings.json, which gives the same ranking for a set
// this small: a vector database earns its keep at thousands of documents.
import { MongoClient } from 'mongodb'

const DATABASE = 'portfolio'
const COLLECTION = 'documents'
export const INDEX_NAME = 'vector_index'

// One connection per server instance, reused across requests: connecting takes seconds.
let client
function database() {
  client ??= new MongoClient(process.env.MONGODB_URI, {
    appName: 'portfolio-chat',
    serverSelectionTimeoutMS: 4000, // give up finding the cluster after this
  })
  return client.db(DATABASE)
}

export const documentsCollection = () => database().collection(COLLECTION)

// How many questions each visitor has asked, for rate limiting (see rateLimit.js).
// Atlas deletes each count when its time window is over, through a TTL index.
let countsIndexed
export function rateLimitCollection() {
  const collection = database().collection('rate_limits')
  countsIndexed ??= collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {
    countsIndexed = undefined // try again on the next question
  })
  return collection
}

// Whether the Gemini quota is used up and until when (see quota.js). Each record is
// deleted a day after its pause ends.
let statusIndexed
export function statusCollection() {
  const collection = database().collection('service_status')
  statusIndexed ??= collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {
    statusIndexed = undefined
  })
  return collection
}

export const closeAtlas = () => client?.close()

// Starts connecting without waiting, so it overlaps with embedding the question.
export function warmUpAtlas() {
  documentsCollection()
  client.connect().catch(() => {}) // a failure shows up again, and is handled, at search time
}

// How Atlas should index the vectors. Gemini's vectors have length 1, so the dot
// product equals cosine similarity and is the cheapest to compute.
export const indexDefinition = (dimensions) => ({
  name: INDEX_NAME,
  type: 'vectorSearch',
  definition: { fields: [{ type: 'vector', path: 'vector', numDimensions: dimensions, similarity: 'dotProduct' }] },
})

// Returns every stored document's id and fingerprint, nearest the question first.
export async function vectorSearch(questionVector, limit) {
  return documentsCollection()
    .aggregate([
      {
        $vectorSearch: {
          index: INDEX_NAME,
          path: 'vector',
          queryVector: questionVector,
          numCandidates: Math.max(100, limit * 4), // how many Atlas looks at before picking the best
          limit,
        },
      },
      { $project: { _id: 1, fingerprint: 1, score: { $meta: 'vectorSearchScore' } } },
    ], { maxTimeMS: 4000 })
    .toArray()
}

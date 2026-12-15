// Embeds every portfolio document and saves the vectors to api/_lib/embeddings.json
// and, when MONGODB_URI is set, to MongoDB Atlas.
// Run `npm run embed` after changing anything in src/data/. Documents that haven't
// changed keep their saved vectors, so only edited ones cost an API call.
import { readFile, writeFile } from 'node:fs/promises'
import { GoogleGenAI } from '@google/genai'
import { buildDocuments } from '../api/_lib/knowledge.js'
import { DIMENSIONS, EMBEDDING_MODEL, documentInput, embed, fingerprint } from '../api/_lib/retrieval.js'
import { INDEX_NAME, closeAtlas, documentsCollection, indexDefinition } from '../api/_lib/atlas.js'

const FILE = new URL('../api/_lib/embeddings.json', import.meta.url)

const saved = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'))
const reusable = saved.model === EMBEDDING_MODEL && saved.dimensions === DIMENSIONS ? saved.documents : {}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
const documents = {}
let embedded = 0
// One document per call: gemini-embedding-2 merges several inputs into a single vector.
for (const doc of buildDocuments()) {
  const print = fingerprint(doc)
  if (reusable[doc.id]?.fingerprint === print) {
    documents[doc.id] = reusable[doc.id]
    continue
  }
  const vector = await embed(ai, documentInput(doc))
  documents[doc.id] = { fingerprint: print, vector: vector.map((v) => Number(v.toFixed(6))) }
  embedded++
  console.log(`embedded ${doc.id}`)
}

await writeFile(FILE, JSON.stringify({ model: EMBEDDING_MODEL, dimensions: DIMENSIONS, documents }) + '\n')
const removed = Object.keys(reusable).filter((id) => !documents[id]).length
console.log(`${embedded} embedded, ${Object.keys(documents).length - embedded} unchanged, ${removed} removed`)

// Copy the vectors to MongoDB Atlas, and create its vector search index the first time.
if (process.env.MONGODB_URI) {
  const collection = documentsCollection()
  const docs = buildDocuments()
  await collection.bulkWrite(
    docs.map((doc) => ({
      replaceOne: {
        filter: { _id: doc.id },
        replacement: { title: doc.title, text: doc.text, ...documents[doc.id] },
        upsert: true,
      },
    })),
  )
  const { deletedCount } = await collection.deleteMany({ _id: { $nin: docs.map((doc) => doc.id) } })
  console.log(`Atlas: ${docs.length} documents saved, ${deletedCount} removed`)

  const existing = await collection.listSearchIndexes(INDEX_NAME).toArray()
  if (!existing.length) {
    await collection.createSearchIndex(indexDefinition(DIMENSIONS))
    console.log('Atlas: creating the vector search index…')
  }
  // A new or changed index takes a little while before it answers queries.
  for (let waited = 0; ; waited += 3) {
    const [status] = await collection.listSearchIndexes(INDEX_NAME).toArray()
    if (status?.queryable && status.status === 'READY') break
    if (waited >= 180) throw new Error(`Atlas index still ${status?.status} after 3 minutes`)
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  console.log('Atlas: vector search index is ready')
  await closeAtlas()
} else {
  console.log('MONGODB_URI is not set, so Atlas was not updated')
}

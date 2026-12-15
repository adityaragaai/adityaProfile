// Embeds every portfolio document and saves the vectors to api/_lib/embeddings.json.
// Run `npm run embed` after changing anything in src/data/. Documents that haven't
// changed keep their saved vectors, so only edited ones cost an API call.
import { readFile, writeFile } from 'node:fs/promises'
import { GoogleGenAI } from '@google/genai'
import { buildDocuments } from '../api/_lib/knowledge.js'
import { DIMENSIONS, EMBEDDING_MODEL, documentInput, embed, fingerprint } from '../api/_lib/retrieval.js'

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

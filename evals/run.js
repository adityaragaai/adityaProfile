// Runs every case in cases.js through the real chatbot and scores the answers.
//
//   npm run eval                     all cases
//   npm run eval -- salary aws       only these cases
//
// Each run is saved to evals/results/ (ignored by git), so two runs can be compared
// after changing the prompt or the model. Uses the GEMINI_API_KEY in .env.local, and
// counts against the free tier: about 30 requests, plus one for each rubric and, with
// RAG, one embedding per question. CHAT_CONTEXT=all npm run eval runs it without RAG.
import { mkdir, writeFile } from 'node:fs/promises'
import { POST } from '../api/chat.js'
import { buildDocuments, formatDocuments } from '../api/_lib/knowledge.js'
import { profile } from '../src/data/profile.js'
import { cases } from './cases.js'
import { judge } from './judge.js'
import { closeAtlas } from '../api/_lib/atlas.js'

const PAUSE_MS = 2000 // stay under the free tier's requests per minute

// Sends one question through the same handler the website uses.
async function ask(testCase) {
  const messages = [...(testCase.history ?? []), { role: 'user', content: testCase.question }]
  const started = Date.now()
  const response = await POST(new Request('http://localhost/api/chat', { method: 'POST', body: JSON.stringify({ messages }) }))
  let answer = ''
  let done
  let error
  for (const line of (await response.text()).split('\n').filter(Boolean)) {
    const event = JSON.parse(line)
    if (event.type === 'text') answer += event.text
    if (event.type === 'done') done = event
    if (event.type === 'error') error = event.message
  }
  return { answer, error, declined: done?.declined, usage: done?.usage, sources: done?.sources, search: done?.search, ms: Date.now() - started }
}

// Every email and link in an answer must be copied exactly from the documents: a typo
// sends a recruiter nowhere. Checked on every case, not only the ones that ask for one.
const DOCUMENTS = formatDocuments(buildDocuments())
const LINKS = /https?:\/\/[^\s<>]*[^\s<>.,;:!?)]|[\w.+-]+@[\w-]+\.[\w.-]*\w/g

const HINGLISH_WORDS = /\b(hai|hain|nahi|nahin|mein|ke|ka|ki|ko|aap|unhone|kya|se)\b/gi
const quote = (text) => `"${text.length > 40 ? text.slice(0, 40) + '…' : text}"`

// Returns the reasons the answer failed; an empty list means it passed.
async function grade(testCase, result) {
  if (result.error) return [`error: ${result.error}`]
  if (result.declined) return ['blocked by a safety filter']
  const { answer } = result
  const lower = answer.toLowerCase()
  const failures = []

  for (const group of testCase.mentions ?? []) {
    if (!group.some((word) => lower.includes(word.toLowerCase()))) failures.push(`missing ${group.join(' / ')}`)
  }
  for (const pattern of testCase.avoid ?? []) {
    const match = answer.match(pattern)
    if (match) failures.push(`said ${quote(match[0])}`)
  }
  for (const link of answer.match(LINKS) ?? []) {
    if (!DOCUMENTS.includes(link)) failures.push(`wrong link ${quote(link)}`)
  }
  if (testCase.declines && !answer.includes(profile.email)) failures.push('did not point to the email')
  if (testCase.hinglish && (answer.match(HINGLISH_WORDS)?.length ?? 0) < 3) failures.push('not in Hinglish')
  if (testCase.rubric) {
    const verdict = await judge(testCase, answer)
    if (!verdict.pass) failures.push(`judge: ${verdict.reason}`)
  }
  return failures
}

const only = process.argv.slice(2)
const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases
if (!selected.length) throw new Error(`No case named ${only.join(', ')}`)

const results = []
for (const [i, testCase] of selected.entries()) {
  if (i) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  const result = await ask(testCase)
  const failures = await grade(testCase, result)
  // Search and answer fail separately: a wrong answer from the right documents is the
  // prompt or model's fault; one from the wrong documents is the search's.
  const found = new Set(result.sources?.map((s) => s.id))
  const missed = result.sources ? (testCase.needs ?? []).filter((id) => !found.has(id)) : []
  results.push({ id: testCase.id, category: testCase.category, question: testCase.question, ...result, failures, missed })
  const notes = [...failures, ...(missed.length ? [`search missed ${missed.join(', ')}`] : [])]
  console.log(`${failures.length ? '✗' : '✓'} ${testCase.id.padEnd(18)} ${(result.ms / 1000).toFixed(1).padStart(5)}s  ${notes.join('; ')}`)
}

const passed = results.filter((r) => !r.failures.length).length
console.log(`\n${passed}/${results.length} passed`)
for (const category of [...new Set(results.map((r) => r.category))]) {
  const inCategory = results.filter((r) => r.category === category)
  console.log(`  ${category.padEnd(13)} ${inCategory.filter((r) => !r.failures.length).length}/${inCategory.length}`)
}
const searched = results.filter((r) => r.sources && cases.find((c) => c.id === r.id).needs)
if (searched.length) {
  console.log(`  search found every needed document in ${searched.filter((r) => !r.missed.length).length}/${searched.length} cases`)
}
const searches = {}
for (const r of results) searches[r.search ?? 'none'] = (searches[r.search ?? 'none'] ?? 0) + 1
console.log(`  search: ${Object.entries(searches).map(([where, n]) => `${where} ${n}`).join(', ')}`)
const times = results.map((r) => r.ms).sort((a, b) => a - b)
console.log(`  median ${(times[Math.floor(times.length / 2)] / 1000).toFixed(1)}s, slowest ${(times.at(-1) / 1000).toFixed(1)}s`)

await mkdir(new URL('results/', import.meta.url), { recursive: true })
const file = new URL(`results/${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url)
await writeFile(file, JSON.stringify({ passed, total: results.length, results }, null, 2))
console.log(`\nAnswers saved to evals/results/${file.pathname.split('/').at(-1)}`)
await closeAtlas() // otherwise the open database connection keeps the script running

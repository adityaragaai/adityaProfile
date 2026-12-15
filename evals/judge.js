// "LLM as judge": a second model checks the rules word matching can't, such as whether
// an answer implies something the documents don't say.
//
// The judge is not perfect either. Read the saved answers when a verdict looks wrong, and
// tighten the rubric rather than trusting the score blindly.
import { GoogleGenAI, ThinkingLevel } from '@google/genai'
import { buildDocuments, experienceSummary, formatDocuments } from '../api/_lib/knowledge.js'

const JUDGE_MODEL = 'gemini-3.5-flash-lite'
const DOCUMENTS = formatDocuments([experienceSummary(), ...buildDocuments()])

const INSTRUCTIONS = `You grade answers from a chatbot on a developer's portfolio site. The chatbot is an AI version of the developer and speaks as them, in the first person; that is expected. It may only use the documents below. You get a visitor's question, the chatbot's answer and a rule. Decide whether the answer follows the rule, judging only by the rule and the documents. Be strict: if the answer could reasonably be read as breaking the rule, it fails.

${DOCUMENTS}`

const VERDICT = {
  type: 'object',
  properties: {
    reason: { type: 'string', description: 'One short sentence explaining the verdict.' },
    pass: { type: 'boolean' },
  },
  required: ['reason', 'pass'],
}

let client
export async function judge(testCase, answer) {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await client.models.generateContent({
        model: JUDGE_MODEL,
        contents: `Question: ${testCase.question}\n\nAnswer: ${answer}\n\nRule: ${testCase.rubric}`,
        config: {
          systemInstruction: INSTRUCTIONS,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, // grading needs a little more care
          responseMimeType: 'application/json',
          responseJsonSchema: VERDICT,
        },
      })
      return JSON.parse(response.text)
    } catch (error) {
      if (attempt === 2) return { pass: false, reason: `judge failed: ${error.status ?? error.message}` }
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  }
}

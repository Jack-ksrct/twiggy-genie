import { getLlama, LlamaChatSession } from 'node-llama-cpp'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
const llama = await getLlama({
  gpu: process.env.CPU_ONLY ? false : 'auto',
  build: 'never',
  progressLogs: false,
})
const model = await llama.loadModel({
  modelPath: fileURLToPath(new URL('../model.gguf', import.meta.url)),
})
const context = await model.createContext({ contextSize: 2048 })
const grammar = await llama.createGrammarForJsonSchema({
  type: 'object',
  properties: {
    tool: {
      enum: ['search_restaurants', 'clarify', 'view_cart', 'track_order'],
    },
    query: { type: 'string' },
    quantity: { type: 'integer' },
  },
  required: ['tool', 'query', 'quantity'],
  additionalProperties: false,
})
const sequence = context.getSequence()
const systemPrompt =
  'You are the read-only planner for an Indian food ordering assistant. Extract the dish name or cuisine as a short English query. Use empty query for dietary, budget, speed, spice or broad requests. Use search_restaurants for any specific food preferences, clarify for vague requests, view_cart for bills, track_order for tracking. Quantity defaults to 1. Reply only in JSON like {"tool":"search_restaurants","query":"chicken biryani","quantity":2}.'
async function plan(text) {
  await sequence.clearHistory()
  const session = new LlamaChatSession({
    contextSequence: sequence,
    systemPrompt,
  })
  try {
    const result = await session.prompt(text, {
      grammar,
      temperature: 0,
      maxTokens: 70,
    })
    return {
      ...grammar.parse(result),
      model: 'Qwen2.5-1.5B-Instruct Q4_K_M',
      tokens: sequence.nextTokenIndex,
    }
  } finally {
    session.dispose({ disposeSequence: false })
  }
}
let queue = Promise.resolve()
let pending = 0
createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/plan' || req.headers.origin) {
    res.writeHead(403).end()
    return
  }
  let data = ''
  for await (const part of req) {
    data += part
    if (data.length > 5000) {
      res.writeHead(413).end()
      return
    }
  }
  try {
    const { text } = JSON.parse(data)
    if (typeof text !== 'string' || text.length > 500) throw Error()
    if (pending >= 4) {
      res.writeHead(503, { 'Retry-After': '5' }).end()
      return
    }
    pending++
    const task = queue
      .then(() => plan(text))
      .finally(() => {
        pending--
      })
    queue = task.catch(() => {})
    const answer = await task
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(answer))
  } catch (e) {
    console.error(e.name)
    res.writeHead(503).end()
  }
}).listen(8012, '127.0.0.1', () => console.log('Qwen ready', llama.gpu))

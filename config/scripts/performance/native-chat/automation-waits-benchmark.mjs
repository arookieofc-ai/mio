import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import {
  resolveBenchmarkCommit,
  baselineTypeScriptSource
} from '../measurement/pinned-benchmark-source.mjs'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        export { pendingWaits } from './src/shared/automation-once'
        export { listBotWaits } from './src/shared/bots/bot-list-waits'
        export { buildBotActivity } from './src/shared/bots/bot-activity-model'
        export { anchorNativeChatTimedRows as anchor } from './src/shared/native-chat/transcript/native-chat-timed-row-anchors'
        export { orderNativeChatDisplayMessages as order } from './src/shared/native-chat/transcript/messages/native-chat-message-order'
        export { foldAutomationRunCards as fold } from './src/shared/native-chat/transcript/native-chat-transcript-projection'
        export { createNativeChatMessageListProjection as create } from './src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-projection'
      `
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    plugins: ref ? [baselineTypeScriptSource(root, ref)] : []
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}#${ref ?? 'new'}`
  )
}
const arms = { before: await load(commit), after: await load() }
function sample(count, pattern = 'mixed') {
  const automations = Array.from({ length: count }, (_, index) => ({
    id: `wait:${index}`,
    name: `Watch ${index}`,
    createdAt: index,
    enabled: index % 9 !== 0,
    nextRunAt: index + 100,
    once: index % 7 === 0 ? undefined : index % 5 === 0 ? {} : { by: 10000 - (index % 37) },
    bot: { botId: `bot-${index % 8}` }
  }))
  const runs = automations.flatMap((automation, index) =>
    Array.from({ length: index % 7 === 0 ? 10 : index % 4 }, (_, offset) => ({
      id: `${index}-${offset}`,
      automationId: automation.id,
      createdAt: index + offset,
      status:
        index % 2 === 1
          ? 'skipped_needs_interactive_auth'
          : index % 3 === 0
            ? 'pending'
            : 'completed',
      trigger: offset === 0 ? 'manual' : index % 5 === 0 ? 'scheduled' : 'event'
    }))
  )
  const byId = Map.groupBy(runs, (run) => run.automationId)
  const activity = {
    bot: { chatSessionId: 'session' },
    sessions: [],
    links: [],
    workers: [],
    runs,
    automations,
    sessionStatus: () => null
  }
  const messages = []
  const add = (role, fields) =>
    messages.push({
      id: `row-${messages.length}`,
      role,
      blocks: [{ type: 'text', text: 'message' }],
      timestamp: messages.length,
      source: 'transcript',
      journalPosition: { sequence: messages.length + 1, index: 0 },
      ...fields
    })
  for (let index = 0; index < count; index++) {
    const automation = automations[index]
    const ending = {
      kind: index % 17 === 0 ? 'expired' : index % 2 === 0 ? 'event' : 'deadline',
      at: index
    }
    const run = {
      runId: `run-${index}`,
      automation,
      wait: ending,
      instructionsLength: 7,
      trigger: 'event'
    }
    if (pattern === 'ordinary') {
      add(index % 3 === 0 ? 'user' : 'assistant', {})
      continue
    }
    if (pattern === 'mixed') {
      add('assistant', { automationSaved: { automation } })
      if (index % 2 === 0) {
        add('system', { automationRunNotStarted: { run } })
      }
    }
    if (ending.kind !== 'expired') {
      add('user', { automationRun: run })
    }
    add('system', { waitEnded: { automation, ending } })
  }
  return { automations, runs, byId, activity, messages }
}
function check(messages) {
  for (const method of ['order', 'fold']) {
    assert.deepStrictEqual(arms.after[method](messages), arms.before[method](messages))
  }
  assert.deepStrictEqual(arms.after.create()(messages), arms.before.create()(messages))
}
let seed = 17
function random(max) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return (seed >>> 6) % max
}
for (let attempt = 0; attempt < 100; attempt++) {
  const { messages, automations, runs, activity } = sample(random(65))
  for (const row of messages) {
    if (random(5) === 0) {
      delete row.journalPosition
    }
    if (random(8) === 0) {
      row.queued = true
    }
    if (random(9) === 0) {
      row.pendingSend = 'active'
    }
    if (random(12) === 0) {
      row.source = 'scrape'
    }
    if (row.waitEnded && random(2)) {
      row.waitEnded = {
        ...row.waitEnded,
        ending: { kind: random(2) ? 'deadline' : 'event', at: random(8) }
      }
    }
    if (row.automationRun && random(4) === 0) {
      delete row.automationRun.wait
    }
  }
  for (const automation of automations) {
    if (random(3) === 0) {
      automation.id = 'same'
    }
  }
  for (let index = messages.length - 1; index > 0; index--) {
    const other = random(index + 1)
    ;[messages[index], messages[other]] = [messages[other], messages[index]]
  }
  check(messages)
  const dated = messages.map(({ id, timestamp }) => ({ id, at: timestamp }))
  const receipts = runs.map(({ id, createdAt }) => ({
    key: id,
    at: random(12) === 0 ? Number.NaN : createdAt - 2
  }))
  assert.deepStrictEqual(arms.after.anchor(dated, receipts), arms.before.anchor(dated, receipts))
  assert.deepStrictEqual(
    arms.after.pendingWaits(automations, runs),
    arms.before.pendingWaits(automations, runs)
  )
  assert.deepStrictEqual(
    arms.after.buildBotActivity(activity),
    arms.before.buildBotActivity(activity)
  )
}
console.log('100 randomized histories matched the baseline')
const rows = []
function measure(name, count, iterations, run) {
  const expected = run(arms.before)
  assert.deepStrictEqual(run(arms.after), expected)
  const samples = { before: [], after: [] }
  for (const pair of schedule) {
    for (const arm of pair) {
      const api = arms[arm]
      let output
      const start = performance.now()
      for (let index = 0; index < iterations; index++) {
        output = run(api)
      }
      samples[arm].push((performance.now() - start) / iterations)
      assert.deepStrictEqual(output, expected)
    }
  }
  const before = medianBenchmarkSamples(samples.before)
  const after = medianBenchmarkSamples(samples.after)
  rows.push({
    name,
    count,
    before: before.toFixed(4),
    after: after.toFixed(4),
    speedup: (before / after).toFixed(2)
  })
}
for (const count of [16, 300, 1000, 4000]) {
  const { automations, runs, byId, activity, messages } = sample(count)
  const iterations = count <= 16 ? 64 : count <= 300 ? 4 : 1
  const plain = sample(count, 'ordinary').messages
  const dated = messages.map(({ id, timestamp }) => ({ id, at: timestamp }))
  const receipts = automations.map(({ id }, index) => ({
    key: id,
    at: Math.floor((index * dated.length) / count)
  }))
  measure('pending', count, iterations, (api) => api.pendingWaits(automations, runs))
  measure('receipt anchors', count, iterations, (api) => api.anchor(dated, receipts))
  measure('listBotWaits', count, iterations, (api) => api.listBotWaits(automations, () => byId))
  measure('buildBotActivity', count, iterations, (api) => api.buildBotActivity(activity))
  measure('messages/ordinary', count, iterations, (api) => api.order(plain))
  measure('fold/ordinary', count, iterations, (api) => api.fold(plain))
  measure('fold/waits', messages.length, iterations, (api) => api.fold(messages))
  measure('desktop/ordinary', count, iterations, (api) => api.create()(plain))
  measure('desktop/waits', messages.length, iterations, (api) => api.create()(messages))
}
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, median ms/call`
)
console.log(
  'Synthetic waits and runs. Receipt anchors use the same messages as desktop/waits, which excludes DOM rendering.'
)
console.table(rows)

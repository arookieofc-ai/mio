import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import {
  baselineTypeScriptSource,
  resolveBenchmarkCommit
} from '../measurement/pinned-benchmark-source.mjs'
import { appendText, history, hostNow, sessionId } from './transcript-benchmark-session.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const mobile = createRequire(resolve(root, 'mobile/package.json'))
const React = mobile('react')
const renderer = mobile('react-test-renderer')
globalThis.IS_REACT_ACT_ENVIRONMENT = true

async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        export { EMPTY_STRUCTURED_AGENT_SESSION as initial, reduceStructuredAgentSession as reduce } from './src/shared/agent-session/view/live-read/structured-agent-session-reducer'
        export { nativeChatTaskListPredecessors as predecessors } from './src/shared/native-chat/input/task-lists/native-chat-task-list-history'
        export { useMobileStructuredTranscript as ingest } from './mobile/src/session/native-chat/transcript/ingestion/use-mobile-structured-transcript'
        export { useMobileStructuredAgentTurnTiming as timing } from './mobile/src/session/native-chat/transcript/ingestion/use-mobile-structured-agent-turn-timing'
        export { useMobileNativeChatMessageDetail as detail } from './mobile/src/session/native-chat/transcript/projection/use-mobile-native-chat-message-detail'
        export { useMobileNativeChatProjection as fold } from './mobile/src/session/native-chat/transcript/projection/use-mobile-native-chat-projection'
        export { useMobileNativeChatTransientData as stage } from './mobile/src/session/native-chat/transcript/projection/use-mobile-native-chat-transient-data'
        export { useMobileNativeChatTurnDisclosure as turns } from './mobile/src/session/native-chat/transcript/turn-state/use-mobile-native-chat-turn-disclosure'
        export { useMobileNativeChatRowKeys as keys } from './mobile/src/session/native-chat/transcript/projection/mobile-native-chat-row-keys'
      `
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    external: ['react', 'react/*'],
    plugins: ref ? [baselineTypeScriptSource(root, ref, ['src', 'mobile/src'])] : []
  })
  const module = { exports: {} }
  const run = compileFunction(bundle.outputFiles[0].text, ['module', 'exports', 'require'])
  run(module, module.exports, mobile)
  return module.exports
}

const arms = { before: await load(commit), after: await load() }
const empty = []
const previews = {}
const source = { client: {}, sessionId }

function Conversation({ api, state, count, role, capture }) {
  const transcript = api.ingest('codex', state, empty, sessionId)
  const timing = api.timing({ ...state, items: transcript.transcriptItems }, `turn-${count - 1}`)
  const { messages, receipts } = transcript
  const full = api.detail(messages, source)
  const folded = api.fold(full.messages, 'codex', [sessionId], false)
  return React.createElement(List, {
    api,
    messages,
    receipts,
    folded,
    timing,
    role,
    capture,
    detail: full.detail
  })
}

function List({ api, messages, receipts, folded, timing, role, capture, detail }) {
  const data = api.stage(
    { folded, streaming: null, pending: empty, imagePreviewsByMessageId: previews },
    sessionId
  )
  const turns = api.turns({
    messages: data,
    enabled: true,
    isWorking: true,
    thinking: role === 'reasoning',
    receipts,
    scopeKey: sessionId,
    ...timing
  })
  const keys = api.keys(folded, messages, sessionId, turns.presentation)
  const predecessors = React.useMemo(
    () => turns.taskListPredecessors ?? api.predecessors(data),
    [api, data, turns.taskListPredecessors]
  )
  const visible = turns.listMessages.slice(-12).map((row, offset, window) => {
    const index = turns.listMessages.length - window.length + offset
    return [keys.keyOf(row), turns.resolveRow(index, row), detail.raw(row.id), detail.state(row.id)]
  })
  React.useLayoutEffect(() => {
    capture({ turns, keys, folded, visible, timing, predecessors })
  })
  return null
}

function snapshot({ turns, keys, folded, visible, timing, predecessors }) {
  const output = {
    folded,
    visible,
    predecessors: [...predecessors],
    rows: turns.listMessages,
    live: turns.liveLine,
    turnKeys: turns.presentation.turnKeys,
    waiting: turns.waitingRows,
    keys: turns.listMessages.map(keys.keyOf),
    placements: keys.runPlacements,
    owners: keys.runOwners,
    timings: timing.settledTurns,
    runs: turns.presentation.workRuns,
    facts: turns.listMessages.map((row, index) => turns.resolveRow(index, row))
  }
  return JSON.stringify(output, (_key, value) =>
    value instanceof Map || value instanceof Set ? [...value] : value
  )
}

let instance
React.act(() => {
  instance = renderer.create(null)
})
function measure(api, count, role, updates) {
  let result
  const capture = (next) => {
    result = next
  }
  let state = api.initial
  function render(event) {
    const start = performance.now()
    state = api.reduce(state, { type: 'event', event }, hostNow)
    React.act(() => {
      instance.update(React.createElement(Conversation, { api, state, count, role, capture }))
    })
    return performance.now() - start
  }
  const open = render(history(count, role))
  assert.equal(result.turns.presentation.turnKeys.at(-1), `user-${count - 1}`)
  let stream = 0
  for (let index = 0; index < updates; index++) {
    const event = appendText(state, index)
    stream += render(event)
    const text = event.batch.items[0].body.blocks[0].text
    const { turns, visible } = result
    assert.equal(visible.at(-1)[2].blocks[0].text, text)
    assert.equal(turns.listMessages.at(-1).blocks[0].text, text)
    assert.equal(turns.presentation.rows.at(-1).blocks[0].text, text)
    if (role === 'reasoning') {
      assert.equal(turns.liveLine.reasoning.markdown, text)
    }
  }
  React.act(() => {
    instance.update(null)
  })
  return { open, stream, output: snapshot(result) }
}

const rows = []
for (const [count, role, updates] of [
  [24, 'assistant', 32],
  [100, 'assistant', 32],
  [300, 'assistant', 24],
  [300, 'reasoning', 24],
  [1500, 'assistant', 16]
]) {
  const samples = { before: [], after: [] }
  let expected
  for (const pair of schedule) {
    for (const arm of pair) {
      const { output, ...times } = measure(arms[arm], count, role, updates)
      expected ??= output
      assert.equal(output, expected, `Projection changed at ${count} turns, ${role}`)
      samples[arm].push(times)
    }
  }
  for (const phase of ['open', 'stream']) {
    const before = medianBenchmarkSamples(samples.before.map((sample) => sample[phase]))
    const after = medianBenchmarkSamples(samples.after.map((sample) => sample[phase]))
    rows.push({
      count,
      role,
      phase,
      frames: phase === 'open' ? 1 : updates,
      beforeMs: before.toFixed(3),
      afterMs: after.toFixed(3),
      speedup: (before / after).toFixed(2)
    })
  }
}
React.act(() => {
  instance.unmount()
})
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, batch medians`
)
console.log(
  'Subscription reducer and mobile React hooks with 12 visible row lookups. No native drawing or network.'
)
console.table(rows)

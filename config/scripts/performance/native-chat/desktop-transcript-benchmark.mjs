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
import { appendText, batch, history, hostNow, sessionId } from './transcript-benchmark-session.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const mobile = createRequire(resolve(root, 'mobile/package.json'))
const React = mobile('react')
const renderer = mobile('react-test-renderer')
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const chat = './src/renderer/src/components/native-chat/'
const contexts = {
  '@/store': 'export const useAppStore = selector => selector({settings:{}})',
  '@/i18n/i18n': 'export const translate = (_key, value) => value',
  '@/i18n/use-translate':
    'const translate = (_key, value) => value; export const useTranslate = () => translate',
  '@/hooks/theme/usePrefersReducedMotion': 'export const usePrefersReducedMotion = () => false',
  'structured-agent-session-launch-label': 'export const structuredAgentLabel = name => name',
  'native-chat-visual-owner': `import { createContext } from 'react'
    export const NativeChatVisualOwnerContext = createContext(null)
    export const useNativeChatVisualOwner = () => null`,
  'native-chat-markdown-image-owner': `import { createContext } from 'react'
    export const NativeChatMarkdownImageOwnerContext = createContext(null)`,
  'native-chat-workers-context':
    'const empty = []; export const useNativeChatWorkers = () => empty',
  'chat-turn-diffs-store':
    'export function publishChatTurnDiffs() { throw Error("Unexpected store write") }',
  'structured-agent-session-journal-reads':
    'export function readStructuredAgentSessionItem() { throw Error("Unexpected host read") }',
  'structured-agent-session-host-support':
    'export function structuredAgentSessionHostCapabilityState() { throw Error("Unexpected host lookup") }',
  NativeChatSubagentSheetHeader:
    'export const NativeChatSubagentNeedsYouLine = () => null, NativeChatSubagentSheetHeader = () => null',
  NativeChatSubagentViewBar: 'export const NativeChatSubagentViewBar = () => null',
  NativeChatSubagentPrompt: 'export const NativeChatSubagentPrompt = () => null',
  NativeChatSubagentSheet: 'export const NativeChatSubagentSheetHandoff = () => null'
}

async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        export { EMPTY_STRUCTURED_AGENT_SESSION as initial, reduceStructuredAgentSession as reduce } from './src/shared/agent-session/view/live-read/structured-agent-session-reducer'
        export { stageBesideStreamedText as layout } from './src/shared/agent-session/view/structured-agent-session-streamed-text-rows'
        export { nativeChatWorkRunEntries as entries } from './src/shared/native-chat/transcript/folding/native-chat-work-run'
        export { useStructuredAgentSessionMessages as ingest } from '${chat}conversation/projection/use-structured-agent-session-messages'
        export { useStructuredAgentTurnTiming as timing } from '${chat}conversation/turns/use-structured-agent-turn-timing'
        export { useNativeChatQuestionReceipts as receipts } from '${chat}conversation/projection/use-native-chat-question-receipts'
        export { useNativeChatTranscriptProjection as project } from '${chat}conversation/projection/use-native-chat-transcript-projection'
        export { useNativeChatSubagentScope as scope } from '${chat}subagents/use-native-chat-subagent-scope'
        export { useNativeChatTaskListPredecessors as predecessors } from '${chat}tools/use-native-chat-task-list-predecessors'
        export { useNativeChatShownRows as shown } from '${chat}conversation/slots/use-native-chat-shown-rows'
        export { useNativeChatTurnDiffs as diffs } from '${chat}tools/diffs/use-native-chat-turn-diffs'
        export { useNativeChatTurnOpenedPullRequests as pulls } from '${chat}tools/pull-requests/use-native-chat-turn-opened-pull-requests'
        export { useNativeChatTranscriptThinking as thinking } from '${chat}conversation/turns/use-native-chat-transcript-thinking'
        export { useNativeChatTurnStatus as status } from '${chat}conversation/turns/use-native-chat-turn-status'
        export { useNativeChatTranscriptTail as tail } from '${chat}conversation/slots/native-chat-transcript-tail-row'
        export { useNativeChatTranscriptSlots as slots } from '${chat}conversation/slots/use-native-chat-transcript-slots'
        export { splitNativeChatSlotsWaitingBehindLiveTurn as split } from '${chat}conversation/slots/native-chat-transcript-slot-selection'
        export { buildNativeChatRailItems as rail } from '${chat}viewport/rail/native-chat-message-rail-items'
      `
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    jsx: 'automatic',
    external: ['react', 'react/*'],
    alias: { '@': resolve(root, 'src/renderer/src') },
    plugins: [
      {
        name: 'desktop-transcript-contexts',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path }) => {
            const name = Object.keys(contexts).find((key) => path.endsWith(key))
            if (name) {
              return { namespace: 'context', path: name }
            }
          })
          builder.onLoad({ filter: /.*/, namespace: 'context' }, ({ path }) => ({
            contents: contexts[path],
            resolveDir: root
          }))
        }
      },
      ...(ref ? [baselineTypeScriptSource(root, ref)] : [])
    ]
  })
  const module = { exports: {} }
  const run = compileFunction(bundle.outputFiles[0].text, ['module', 'exports', 'require'])
  run(module, module.exports, mobile)
  return module.exports
}

const empty = []
const expandedTurnKeys = new Set()
function Conversation({ api, state, capture }) {
  const { items, submissions, latestTurn } = state
  const messages = api.ingest(items, empty, submissions)
  const timing = api.timing(state, latestTurn.turn.turnId)
  const receipts = api.receipts(items)
  const agent = 'codex'
  const projection = api.project({ agent, sessionId, messages }, items, submissions, latestTurn)
  const scope = api.scope({
    conversation: projection.messages,
    subagentRows: projection.subagentRows,
    journalItems: items,
    journalSubmissions: submissions,
    latestTurn,
    isWorking: true
  })
  const { liveTurnKey, unresolvedRowIds } = scope.turnRows
  const predecessors = api.predecessors(scope.messages)
  const shown = api.shown(scope.turnRows)
  const diffs = api.diffs(scope.conversationTurns, scope.rowsInOrder)
  const pulls = api.pulls(scope.conversationTurns, scope.rowsInOrder)
  const thinking = api.thinking(items, latestTurn, false)
  const turnStatuses = api.status({
    turnKeys: shown.turnKeys,
    liveTurnKey,
    isWorking: true,
    ...timing,
    thinking
  })
  const line = api.tail(true, null, { shown, liveTurnKey, inSubagent: false, agent })
  const transcript = api.slots({
    ...shown,
    unresolvedRowIds,
    liveTurnKey,
    receipts,
    turnStatuses,
    expandedTurnKeys,
    isWorking: true,
    lifecycleWorking: false,
    line: { ...line, thinking },
    subagentHeads: scope.heads,
    openedPullRequests: pulls.byTurn
  })
  const split = api.split(transcript.slots, items, false, submissions, {
    latestTurn,
    working: true
  })
  const layout = api.layout(split.slots)
  const rail = React.useMemo(() => api.rail(layout), [api, layout])
  React.useLayoutEffect(() => {
    capture({
      ...split,
      liveTurnKey,
      liveLine: transcript.liveLine,
      turnKeys: shown.turnKeys,
      rail,
      diffs,
      pulls,
      predecessors,
      turnStatuses,
      receipts
    })
  })
  return null
}

function command(head, callId = 'last', state = 'running') {
  return {
    kind: 'tool-call',
    callId,
    name: 'shell',
    state,
    input: { command: 'echo hello', cwd: null },
    output: { head, truncated: false, byteLength: head.length, digest: head }
  }
}

function initialHistory(count, mode) {
  const event = history(count, 'assistant')
  const { items, window } = event.page
  const last = items.at(-1)
  if (mode === 'command') {
    last.body = command('initial')
  }
  if (mode === 'grouped') {
    last.body = command('earlier', 'prior', 'completed')
    items.push({
      ...last,
      itemId: 'thought',
      sequence: last.sequence + 1,
      body: {
        kind: 'message',
        role: 'reasoning',
        state: 'completed',
        blocks: [{ type: 'text', text: 'Continue' }]
      }
    })
    items.push({
      ...last,
      itemId: 'command',
      sequence: last.sequence + 2,
      body: command('initial')
    })
    window.nextCursor.sequence = items.length
  }
  return event
}

function nextFrame(state, mode, index) {
  if (mode === 'text') {
    return appendText(state, index)
  }
  const prior = state.items.at(-1)
  if (mode === 'append') {
    return batch(state, {
      ...prior,
      itemId: `new-${index}`,
      sequence: prior.sequence + 1,
      body: {
        kind: 'message',
        role: 'assistant',
        blocks: [{ type: 'text', text: `More ${index}` }]
      }
    })
  }
  return batch(state, {
    ...prior,
    revision: prior.revision + 1,
    body: command(`${prior.body.output.head}\nline ${index}`)
  })
}

let instance
React.act(() => {
  instance = renderer.create(null)
})
function measure(api, count, mode, updates) {
  let result
  let state = api.initial
  const capture = (next) => {
    result = next
  }
  function render(event) {
    const start = performance.now()
    state = api.reduce(state, { type: 'event', event }, hostNow)
    React.act(() => {
      instance.update(React.createElement(Conversation, { api, state, capture }))
    })
    return performance.now() - start
  }
  const open = render(initialHistory(count, mode))
  let stream = 0
  for (let index = 0; index < updates; index++) {
    const event = nextFrame(state, mode, index)
    stream += render(event)
    assert.equal(result.liveTurnKey, `user-${count - 1}`)
    const last = result.slots.at(-1)
    const expected = event.batch.items[0].body
    if (expected.kind === 'message') {
      assert.equal(last.message.blocks.at(-1).text, expected.blocks[0].text)
    } else {
      const blocks =
        mode === 'grouped' ? api.entries(api.layout(last.workRun)).blocks : last.message.blocks
      assert.equal(blocks.at(-1).output, expected.output.head)
    }
  }
  React.act(() => instance.update(null))
  return { open, stream, result: { ...result, predecessors: [...result.predecessors] } }
}

const arms = { before: await load(commit), after: await load() }
const rows = []
for (const [count, mode, updates] of [
  [24, 'command', 24],
  [100, 'command', 24],
  [300, 'command', 16],
  [1500, 'command', 10],
  [1500, 'grouped', 10],
  [1500, 'text', 10],
  [1500, 'append', 10]
]) {
  const samples = { before: [], after: [] }
  for (const pair of schedule) {
    let expected
    for (const arm of pair) {
      const { result, ...times } = measure(arms[arm], count, mode, updates)
      if (expected) {
        assert.deepStrictEqual(result, expected)
      }
      expected = result
      samples[arm].push(times)
    }
  }
  for (const phase of ['open', 'stream']) {
    const before = medianBenchmarkSamples(samples.before.map((sample) => sample[phase]))
    const after = medianBenchmarkSamples(samples.after.map((sample) => sample[phase]))
    rows.push({
      count,
      mode,
      phase,
      frames: phase === 'open' ? 1 : updates,
      beforeMs: before.toFixed(3),
      afterMs: after.toFixed(3),
      speedup: (before / after).toFixed(2)
    })
  }
}
React.act(() => instance.unmount())
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, batch medians`
)
console.log(
  'Desktop reducer and React hooks through transcript slots and rail. No native drawing or network.'
)
console.table(rows)

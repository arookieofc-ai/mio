import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createConnection, createServer } from 'node:net'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import {
  baselineTypeScriptSource,
  resolveBenchmarkCommit
} from '../measurement/pinned-benchmark-source.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const stream = './src/main/daemon/transport/stream/daemon-stream-'
const daemonEntry = `
  export { attachStreamEventReader } from './src/main/daemon/transport/client/daemon-client-ndjson-readers'
  export { DaemonStreamDataBatcher } from '${stream}data-batcher'
  export { createPendingStreamDataBatch } from '${stream}data-batch'
  export { appendDaemonStreamData } from '${stream}data-entry'
  export { dropOldestQueuedForSession } from '${stream}keep-tail-drop'
  export { salvageDroppedDaemonStreamQueries } from '${stream}query-salvage'
`
const rendererEntry = `
  export { reorderProjectedTabOrder, tabOrderMoves } from './src/shared/workspace-layout/tab-groups/tab-order'
  export { findTabAndWorktree } from '@/store/slices/tabs/tab-group-state'
  export { replaceTabBuckets } from '@/store/record-transitions/keyed-record-transitions'
  export { resolvePaneKey } from '@/lib/agent-status/ownership/agent-status-pane-ownership'
  export { createUiActivityActions } from '@/store/slices/ui/ui-slice-activity-actions'
  export { buildRuntimeSessionPlaceholders } from '@/store/terminals/hydration/workspace-terminal-placeholders'
  export { addHydratedSshWorktreePlaceholders } from '@/store/terminals/hydration/workspace-terminal-ssh-placeholders'
`

async function loadEntry(entry, plugins, browser, clock = Date) {
  const result = await build({
    stdin: { contents: entry, resolveDir: root, loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    alias: { '@': resolve(root, 'src/renderer/src') },
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true' },
    plugins
  })
  const module = { exports: {} }
  const run = compileFunction(result.outputFiles[0].text, [
    'module',
    'exports',
    'require',
    'window',
    'Date'
  ])
  run(module, module.exports, createRequire(import.meta.url), browser, clock)
  return module.exports
}

async function load(commit) {
  const plugins = commit ? [baselineTypeScriptSource(root, commit)] : []
  const notifications = {}
  class Clock extends Date {
    static now() {
      return 1_800_000_000_000
    }
  }
  const daemon = await loadEntry(daemonEntry, plugins)
  const renderer = await loadEntry(rendererEntry, plugins, { api: { notifications } }, Clock)
  return { ...daemon, ...renderer, notifications }
}

function fleet(workspaces, terminals) {
  const state = {
    tabsByWorktree: {},
    unifiedTabsByWorktree: {},
    terminalLayoutsByTabId: {},
    repos: [{ id: 'repo', path: '/repo', connectionId: null }],
    worktreesByRepo: { repo: [] },
    agentStatusByPaneKey: new Map(),
    unreadAgentCompletionPanes: {},
    manuallyUnreadTurnsByPaneKey: {},
    acknowledgedAgentsByPaneKey: {},
    ptyIdsByTabId: {},
    folderWorkspaces: [],
    projectGroups: []
  }
  const leafId = '40b64f93-698c-4caf-8676-67b929437018'
  const paneKeys = []
  for (let index = 0; index < workspaces; index++) {
    const folder = index >= (workspaces * 18) / 19
    const path = `/repo/worktree-${index}`
    const worktreeId = folder ? `folder:folder-${index}` : `repo::${path}`
    const unified = []
    const tabs = []
    state.unifiedTabsByWorktree[worktreeId] = unified
    state.tabsByWorktree[worktreeId] = tabs
    if (!folder) {
      state.worktreesByRepo.repo.push({ id: worktreeId, repoId: 'repo', path })
      unified.push({
        id: `chat-${index}`,
        contentType: 'agent-session',
        entityId: `session-${index}`,
        worktreeId
      })
    }
    if (index % Math.floor(workspaces / terminals) === 0 && paneKeys.length < terminals) {
      const id = `terminal-${index}`
      const paneKey = `${id}:${leafId}`
      const ptyId = `pty-${index}`
      paneKeys.push(paneKey)
      tabs.push({ id, title: `Terminal ${index}`, worktreeId, ptyId })
      unified.push({
        id: `view-${id}`,
        contentType: 'terminal',
        entityId: id,
        label: id,
        worktreeId
      })
      state.terminalLayoutsByTabId[id] = {
        root: { type: 'leaf', leafId },
        ptyIdsByLeafId: { [leafId]: ptyId }
      }
      state.agentStatusByPaneKey.set(paneKey, {
        state: 'done',
        paneKey,
        worktreeId,
        stateStartedAt: 1_799_999_999_999
      })
    }
  }
  const ids = Object.values(state.unifiedTabsByWorktree)
    .flat()
    .map((tab) => tab.id)
  return { state, paneKeys, ids }
}

function acknowledge(api, { state, paneKeys }) {
  let store = { ...state }
  let dismissed
  api.notifications.dismiss = (ids) => {
    dismissed = ids
  }
  const actions = api.createUiActivityActions(
    (update) => {
      store = { ...store, ...update(store) }
    },
    () => store
  )
  return () => {
    actions.acknowledgeAgents(paneKeys)
    return { acknowledged: store.acknowledgedAgentsByPaneKey, dismissed }
  }
}

function lookupAfterEdits(api, workspaces, tabsPerWorkspace, remove) {
  const buckets = Array.from({ length: workspaces }, (_, workspace) => [
    `workspace-${workspace}`,
    Array.from({ length: tabsPerWorkspace }, (_, index) => ({
      id: `tab-${workspace}-${index}`,
      label: 'initial'
    }))
  ])
  let tabs = Object.fromEntries(buckets)
  api.findTabAndWorktree(tabs, 'tab-0-0')
  const snapshots = []
  for (let step = 0; step < 100; step++) {
    const workspace = step % workspaces
    const key = `workspace-${workspace}`
    const rows = tabs[key]
    const next = remove ? rows.slice(1) : [{ ...rows[0], label: `edit-${step}` }, ...rows.slice(1)]
    tabs = api.replaceTabBuckets(tabs, [[key, next]])
    const target = next[0]?.id ?? `tab-${workspace + 1}-0`
    snapshots.push([tabs, target])
  }
  return () => snapshots.map(([snapshot, id]) => api.findTabAndWorktree(snapshot, id))
}

function streamClient(api, writableLength = 0, clientIds = ['client']) {
  const lines = []
  const completions = []
  const pauses = []
  const streamSocket = {
    destroyed: false,
    writableLength,
    write(line, complete) {
      lines.push(line)
      completions.push(complete)
      return true
    }
  }
  const clients = new Map(
    clientIds.map((id) => [id, { streamSocket: { ...streamSocket }, streamFraming: 'ndjson' }])
  )
  const batcher = new api.DaemonStreamDataBatcher((id) => clients.get(id), {
    isSessionAttachedToClient: () => true,
    isSessionDroppable: (sessionId) => sessionId.startsWith('background-'),
    onProducerBackpressureChanged(sessionId, paused) {
      pauses.push([sessionId, paused])
      return true
    }
  })
  return { batcher, lines, completions, pauses }
}

function producerBurst(api, count, length = 100, background = false) {
  const { batcher, lines, completions, pauses } = streamClient(api)
  const prefix = background ? 'background' : 'session'
  const ids = Array.from({ length: count }, (_, index) => `${prefix}-${index}`)
  const data = 'x'.repeat(length)
  const options = { seq: length }
  return () => {
    for (const id of ids) {
      batcher.enqueue('client', id, data, options)
    }
    batcher.flush('client')
    for (const complete of completions) {
      complete()
    }
    return { lines, pauses, held: batcher.queuedCharsForClient('client') }
  }
}

function concurrentClients(api, count, paused) {
  const clientIds = ['first', 'second']
  const { batcher, lines, completions, pauses } = streamClient(api, 0, clientIds)
  const sessions = Array.from({ length: count }, (_, index) => [
    clientIds[index % clientIds.length],
    `session-${index}`
  ])
  const data = 'x'.repeat(100)
  const flood = 'y'.repeat(160 * 1024)
  return () => {
    if (paused) {
      batcher.enqueue('first', 'flood', flood)
    }
    for (const [clientId, sessionId] of sessions) {
      batcher.enqueue(clientId, sessionId, data)
    }
    for (const clientId of clientIds) {
      batcher.flush(clientId)
    }
    for (const complete of completions) {
      complete()
    }
    return { lines, pauses, held: clientIds.map((id) => batcher.queuedCharsForClient(id)) }
  }
}

const loopbackPayload = `${'终端 test'.padEnd(99, 'x')}\n`

async function loopbackBurst(api, streamFraming, ids) {
  const host = '127.0.0.1'
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const accepted = once(server, 'connection')
  const receiver = createConnection({ host, port: server.address().port })
  const [[streamSocket]] = await Promise.all([accepted, once(receiver, 'connect')]).finally(() =>
    server.close()
  )
  streamSocket.setNoDelay()
  const client = { streamSocket, streamFraming }
  const messages = []
  const pauses = []
  const batcher = new api.DaemonStreamDataBatcher(() => client, {
    isSessionAttachedToClient: () => true,
    onProducerBackpressureChanged(sessionId, paused) {
      pauses.push([sessionId, paused])
      return true
    }
  })
  const reader = api.attachStreamEventReader(
    receiver,
    { streamFraming, remainder: Buffer.alloc(0) },
    (event) => messages.push(event)
  )
  return async () => {
    try {
      receiver.setTimeout(15_000, () => receiver.destroy(new Error('Loopback receiver stalled')))
      const finished = Promise.all([once(receiver, 'end'), once(streamSocket, 'finish')])
      for (const id of ids) {
        batcher.enqueue('client', id, loopbackPayload)
      }
      batcher.flush('client')
      streamSocket.end()
      await finished
      return { messages, pauses, held: batcher.queuedCharsForClient('client') }
    } finally {
      reader.detach()
      batcher.clear()
      streamSocket.destroy()
      receiver.destroy()
    }
  }
}

function interactiveEcho(api, depth) {
  const { batcher, lines, completions, pauses } = streamClient(api, 200 * 1024)
  for (let index = 0; index < depth; index++) {
    batcher.enqueue('client', `background-${index % 16}`, 'line\n', { seq: index })
  }
  return () => {
    for (let index = 0; index < 256; index++) {
      batcher.enqueue('client', 'echo', index % 2 ? 'a' : '字', {
        seq: index,
        flushImmediately: true,
        flushMaxChars: 1024
      })
      completions[index]()
    }
    const held = batcher.queuedCharsForClient('client')
    batcher.clear()
    return { lines, pauses, held }
  }
}

function trimBackground(api, count) {
  const batch = api.createPendingStreamDataBatch()
  const payload = 'x'.repeat(Math.ceil(1_048_577 / count))
  const query = '\x1b[6n'.padEnd(payload.length, 'x')
  for (let index = 0; index < count; index++) {
    api.appendDaemonStreamData(batch, 'busy', index % 211 === 0 ? query : payload, { seq: index })
    api.appendDaemonStreamData(batch, 'other', 'y', { seq: index })
  }
  return () => {
    api.dropOldestQueuedForSession(batch, 'busy', 512 * 1024, api.salvageDroppedDaemonStreamQueries)
    return batch
  }
}

const baseline = process.argv[2] ?? 'HEAD'
const commit = resolveBenchmarkCommit(root, baseline)
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const implementations = { before: await load(commit), after: await load() }
const results = []
async function measure(label, prepare, verify) {
  const samples = { before: [], after: [] }
  async function run(arm, timed) {
    const operation = await prepare(implementations[arm])
    const start = performance.now()
    const result = operation()
    const output = result instanceof Promise ? await result : result
    if (timed) {
      samples[arm].push(performance.now() - start)
    }
    return output
  }
  const expected = await run('before', false)
  verify?.(expected)
  assert.deepStrictEqual(await run('after', false), expected, label)
  for (const arms of schedule) {
    for (const arm of arms) {
      assert.deepStrictEqual(await run(arm, true), expected, label)
    }
  }
  const before = medianBenchmarkSamples(samples.before)
  const after = medianBenchmarkSamples(samples.after)
  results.push({ label, before, after, speedup: before / after })
}

console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, median elapsed time`
)
for (const [workspaces, terminals] of [
  [38, 10],
  [1900, 200]
]) {
  const data = fleet(workspaces, terminals)
  const { state, ids, paneKeys } = data
  await measure(`Lookup ${ids.length} tabs, cold index`, (api) => {
    const tabs = fleet(workspaces, terminals).state.unifiedTabsByWorktree
    api.findTabAndWorktree({}, 'empty')
    return () => ids.map((id) => api.findTabAndWorktree(tabs, id))
  })
  await measure(`Lookup ${terminals} tabs after rename`, (api) => {
    const source = state.unifiedTabsByWorktree
    const workspace = Object.keys(source)[5]
    const renamed = source[workspace].map((tab) => ({ ...tab, label: 'renamed' }))
    api.findTabAndWorktree(source, ids[0])
    const tabs = api.replaceTabBuckets(source, [[workspace, renamed]])
    const targets = ids.slice(0, terminals)
    return () => targets.map((id) => api.findTabAndWorktree(tabs, id))
  })
  await measure(
    `Resolve ${terminals} panes, stable snapshot`,
    (api) => () => paneKeys.map((key) => api.resolvePaneKey(state, key))
  )
  await measure(
    `Acknowledge ${terminals} panes`,
    (api) => acknowledge(api, data),
    (output) => {
      assert.equal(Object.keys(output.acknowledged).length, terminals)
      assert.equal(output.dismissed.length, terminals)
    }
  )
}
for (const [workspaces, tabs] of [
  [1, 2000],
  [100, 20],
  [1900, 1]
]) {
  for (const remove of [false, true]) {
    const action = remove ? 'removals' : 'renames'
    await measure(
      `Lookups after 100 ${action}, ${workspaces} × ${tabs} tabs`,
      (api) => lookupAfterEdits(api, workspaces, tabs, remove),
      (rows) => assert.ok(rows.every((row) => row !== null))
    )
  }
}
for (const size of [20, 300, 2000]) {
  const order = Array.from({ length: size }, (_, index) => `tab-${index}`)
  const moving = order[3]
  const projected = order.filter((id, index) => index % 5 !== 1 && id !== moving)
  projected.push(moving)
  await measure(
    `Project and mirror one move among ${size} tabs`,
    (api) => () => {
      const reordered = api.reorderProjectedTabOrder(order, projected, moving)
      return { reordered, moves: api.tabOrderMoves(order, reordered) }
    },
    ({ reordered, moves }) => {
      assert.deepStrictEqual(reordered, [...order.filter((id) => id !== moving), moving])
      assert.deepStrictEqual(moves, [{ tabId: moving, index: size - 1 }])
    }
  )
}
const remote = fleet(1900, 200).state.tabsByWorktree
const repos = [{ id: 'repo', connectionId: 'remote' }]
const runtimeHostIdByWorkspaceSessionKey = Object.fromEntries(
  Object.keys(remote).map((id) => [id, 'runtime:remote'])
)
await measure(
  'Restore 1800 runtime worktrees',
  (api) => () =>
    api.buildRuntimeSessionPlaceholders({
      repos,
      worktreesByRepo: {},
      runtimeHostIdByWorkspaceSessionKey
    })
)
await measure(
  'Restore 1800 SSH worktrees',
  (api) => () => api.addHydratedSshWorktreePlaceholders(repos, {}, remote)
)
for (const [count, length, background] of [
  [10, 100, false],
  [300, 100, false],
  [3000, 100, false],
  [3000, 100, true],
  [1000, 4096, false],
  [1000, 4096, true]
]) {
  const mode = background ? 'background' : 'foreground'
  await measure(
    `In-memory ${mode}, ${count} sessions × ${length} chars`,
    (api) => producerBurst(api, count, length, background),
    (output) => {
      assert.equal(output.lines.length, count)
      for (const line of output.lines) {
        const { payload } = JSON.parse(line)
        assert.equal(payload.data.length, length)
        assert.equal(payload.seq, length)
        assert.equal(payload.sequenceChars, length)
      }
      assert.equal(output.held, 0)
      assert.equal(output.pauses.length, 0)
    }
  )
}
for (const count of [10, 1000]) {
  for (const paused of [false, true]) {
    await measure(
      `Two clients, ${count} sessions${paused ? ' plus one paused producer' : ''}`,
      (api) => concurrentClients(api, count, paused),
      ({ lines, pauses, held }) => {
        assert.deepStrictEqual(held, [0, 0])
        const streams = new Map()
        for (const line of lines) {
          const { sessionId, payload } = JSON.parse(line)
          streams.set(sessionId, (streams.get(sessionId) ?? '') + payload.data)
        }
        assert.equal(streams.size, count + Number(paused))
        assert.equal(streams.get('flood'), paused ? 'y'.repeat(160 * 1024) : undefined)
        for (let index = 0; index < count; index++) {
          assert.equal(streams.get(`session-${index}`), 'x'.repeat(100))
        }
        assert.deepStrictEqual(
          pauses,
          paused
            ? [
                ['flood', true],
                ['flood', false]
              ]
            : []
        )
      }
    )
  }
}
for (const depth of [0, 1024, 8192]) {
  await measure(
    `256 interactive echoes past ${depth} queued entries`,
    (api) => interactiveEcho(api, depth),
    (output) => {
      assert.equal(output.lines.length, 256)
      assert.equal(output.held, depth * 5)
      assert.equal(output.pauses.length, 0)
    }
  )
}
for (const count of [64, 8192, 32768]) {
  await measure(`Trim ${count} interleaved pairs`, (api) => trimBackground(api, count))
}
for (const count of [10, 300, 3000]) {
  const ids = Array.from({ length: count }, (_, index) => `session-${index}`)
  for (const framing of ['ndjson', 'binary-v1']) {
    await measure(
      `TCP loopback ${framing}, send and parse ${count} sessions`,
      (api) => loopbackBurst(api, framing, ids),
      ({ messages, pauses, held }) => {
        assert.equal(held, 0)
        assert.deepStrictEqual(pauses, [])
        assert.deepStrictEqual(
          messages,
          ids.map((sessionId) => ({
            type: 'event',
            event: 'data',
            sessionId,
            payload: { data: loopbackPayload }
          }))
        )
      }
    )
  }
}
console.table(
  results.map(({ label, before, after, speedup }) => ({
    label,
    beforeMs: before.toFixed(3),
    afterMs: after.toFixed(3),
    speedup: speedup.toFixed(2)
  }))
)
const beforeTotal = results.reduce((sum, row) => sum + row.before, 0)
const afterTotal = results.reduce((sum, row) => sum + row.after, 0)
const meanLogSpeedup = results.reduce((sum, row) => sum + Math.log(row.speedup), 0) / results.length
console.log(
  `Sum of ${results.length} scenario medians (ms): ${beforeTotal.toFixed(3)} → ${afterTotal.toFixed(3)} (${(beforeTotal / afterTotal).toFixed(2)}×)`
)
console.log(`Equal-weight geometric mean of speedups: ${Math.exp(meanLogSpeedup).toFixed(2)}×`)

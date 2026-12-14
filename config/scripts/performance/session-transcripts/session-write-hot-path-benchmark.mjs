#!/usr/bin/env node
// Benchmark production scrollback capping and pane-key remapping against scan/rebuild baselines.
// Snapshot disk rewrite is measured separately (#18764).
import { performance } from 'node:perf_hooks'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { medianBenchmarkSamples as median } from '../measurement/benchmark-sample-summary.mjs'
import { registerBenchmarkTypeScriptImports } from '../measurement/benchmark-typescript-imports.mjs'

registerBenchmarkTypeScriptImports(import.meta.filename)

const ROOT = path.resolve(import.meta.dirname, '../../../..')
const ROUNDS = Number(process.env.MIO_SESSION_WRITE_BENCH_ROUNDS ?? '9')
const LEAVES = Number(process.env.MIO_SESSION_WRITE_BENCH_LEAVES ?? '8')
const PANE_KEYS = Number(process.env.MIO_SESSION_WRITE_BENCH_PANE_KEYS ?? '2000')

for (const [name, value] of [
  ['MIO_SESSION_WRITE_BENCH_ROUNDS', ROUNDS],
  ['MIO_SESSION_WRITE_BENCH_LEAVES', LEAVES],
  ['MIO_SESSION_WRITE_BENCH_PANE_KEYS', PANE_KEYS]
]) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got ${value}`)
  }
}

const { capTerminalScrollbackSessionBuffer } = await import(
  pathToFileURL(
    path.join(ROOT, 'src/shared/workspace-session/workspace-session-terminal-buffers.ts')
  ).href
)
const { TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT } = await import(
  pathToFileURL(path.join(ROOT, 'src/shared/terminal/replay/terminal-scrollback-limits.ts')).href
)
const { indexLegacyPaneKeyRemaps, remapWorkspacePaneUi } = await import(
  pathToFileURL(path.join(ROOT, 'src/main/persistence/restoring-sessions/pane-key-remapping.ts'))
    .href
)
const { clampUtf8TextTail, measureUtf8ByteLength } = await import(
  pathToFileURL(path.join(ROOT, 'src/shared/text/utf8-byte-limits.ts')).href
)
const { isTerminalLeafId, makePaneKey, parsePaneKey } = await import(
  pathToFileURL(path.join(ROOT, 'src/shared/workspace-layout/stable-pane-id.ts')).href
)

function timeRounds(run) {
  const samples = []
  run()
  for (let round = 0; round < ROUNDS; round += 1) {
    const start = performance.now()
    run()
    samples.push(performance.now() - start)
  }
  return median(samples)
}

function report(label, baselineMs, currentMs, extra = '') {
  const speedup = baselineMs / currentMs
  console.log(
    `${label}\n  before ${baselineMs.toFixed(3)} ms → after ${currentMs.toFixed(3)} ms  (${speedup.toFixed(1)}x)${extra}`
  )
  return speedup
}

// Scan UTF-8 bytes before clamping; compare with the production budget probe.
function baselineCapScrollbackBuffer(buffer) {
  if (
    buffer.length <= TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT &&
    !measureUtf8ByteLength(buffer, {
      stopAfterBytes: TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT
    }).exceededLimit
  ) {
    return buffer
  }
  return clampUtf8TextTail(buffer, TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT).text
}

// A terminal that has been running a while sits at the cap, which is the case that scanned in full.
const scrollbackLine = `${'[0m'}build output line with a path /Users/dev/project/src/index.ts and a status ok\n`
let atCapBuffer = ''
while (atCapBuffer.length < TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT) {
  atCapBuffer += scrollbackLine
}
atCapBuffer = atCapBuffer.slice(0, TERMINAL_SCROLLBACK_SESSION_BUFFER_BYTE_LIMIT)

if (capTerminalScrollbackSessionBuffer(atCapBuffer) !== baselineCapScrollbackBuffer(atCapBuffer)) {
  throw new Error('scrollback cap disagreed with the baseline implementation')
}

// The session write runs the prune twice, once per retained leaf.
const CAP_CALLS_PER_WRITE = LEAVES * 2
const capBaselineMs = timeRounds(() => {
  for (let call = 0; call < CAP_CALLS_PER_WRITE; call += 1) {
    baselineCapScrollbackBuffer(atCapBuffer)
  }
})
const capCurrentMs = timeRounds(() => {
  for (let call = 0; call < CAP_CALLS_PER_WRITE; call += 1) {
    capTerminalScrollbackSessionBuffer(atCapBuffer)
  }
})

console.log(
  `Session-write hot path — ${LEAVES} retained scrollback leaves, ${PANE_KEYS} accumulated pane keys\n`
)
report(
  `1. scrollback UTF-8 budget scan (${CAP_CALLS_PER_WRITE} calls/write @ ${(atCapBuffer.length / 1024).toFixed(0)} KB)`,
  capBaselineMs,
  capCurrentMs
)

function makePaneFixture(history, live) {
  const paneKeys = {}
  const leavesByTab = new Map()
  for (let index = 0; index < history; index += 1) {
    const tabId = `tab-${index % 64}`
    const leafId = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`
    paneKeys[makePaneKey(tabId, leafId)] = index
    if (index < live) {
      const leaves = leavesByTab.get(tabId) ?? new Map()
      leaves.set(leafId, leafId)
      leavesByTab.set(tabId, leaves)
    }
  }
  return { paneKeys, leavesByTab }
}

// Before: look up aliases by walking accumulated keys, even when all live leaves are durable.
function scanRemap(values, leavesByTab) {
  const targetFor = (key) => {
    if (parsePaneKey(key)) {
      return null
    }
    const delimiter = key.indexOf(':')
    if (delimiter <= 0 || delimiter === key.length - 1) {
      return null
    }
    const tab = key.slice(0, delimiter)
    const leaf = leavesByTab.get(tab)?.get(key.slice(delimiter + 1))
    return leaf && isTerminalLeafId(leaf) ? makePaneKey(tab, leaf) : null
  }
  if (!values || !Object.keys(values).some((key) => targetFor(key) !== null)) {
    return { values, changed: false }
  }
  const next = {}
  for (const [key, value] of Object.entries(values)) {
    const target = targetFor(key) ?? key
    next[target] = next[target] === undefined ? value : Math.max(next[target], value)
  }
  return { values: next, changed: true }
}

function beforeWrite(maps, leavesByTab) {
  return maps.map((values) => scanRemap(values, leavesByTab))
}

const fields = [
  'acknowledgedAgentsByPaneKey',
  'activityClearedAtByPaneKey',
  'manuallyUnreadTurnsByPaneKey'
]

function afterWrite(ui, leavesByTab) {
  const patch = remapWorkspacePaneUi(ui, indexLegacyPaneKeyRemaps(leavesByTab))
  return fields.map((field) => ({
    values: patch?.[field] ?? ui[field],
    changed: Object.hasOwn(patch ?? {}, field)
  }))
}

function checkWrite(maps, leavesByTab) {
  const before = beforeWrite(maps, leavesByTab)
  const after = afterWrite(toPaneUi(maps), leavesByTab)
  if (
    JSON.stringify(before) !== JSON.stringify(after) ||
    before.some((entry, i) => (entry.values === maps[i]) !== (after[i].values === maps[i]))
  ) {
    throw new Error('pane-key remap changed values, enumeration order or no-op identity')
  }
}

const uuid = '00000000-0000-4000-8000-000000000001'
const anotherUuid = '00000000-0000-4000-8000-000000000002'
const legacy = new Map([
  [
    'tab-0',
    new Map([
      ['0', uuid],
      ['legacy:2', uuid],
      [uuid, anotherUuid],
      ['bad', 'not-a-uuid']
    ])
  ],
  ['tab:invalid', new Map([['0', uuid]])]
])
const mixed = {
  'tab-0:0': 3,
  [makePaneKey('tab-0', uuid)]: 5,
  'tab-0:legacy:2': 7,
  'tab-0:bad': 6,
  'tab:invalid:0': 9
}
const inherited = Object.create({ 'tab-0:0': 10 })
const nonEnumerable = Object.defineProperty({}, 'tab-0:0', { value: 1 })
checkWrite([mixed, inherited, nonEnumerable], legacy)
checkWrite([undefined, {}, { 'tab-0:0': 2 }], legacy)

function toPaneUi(maps) {
  return Object.fromEntries(fields.map((field, index) => [field, maps[index]]))
}

function measureWorkload(label, maps, leaves) {
  checkWrite(maps, leaves)
  const ui = toPaneUi(maps)
  const samples = [[], []]
  const writesPerSample = 30
  const runs = [() => beforeWrite(maps, leaves), () => afterWrite(ui, leaves)]
  for (const run of runs) {
    for (let i = 0; i < writesPerSample; i += 1) {
      run()
    }
  }
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const lane of round % 2 === 0 ? [0, 1] : [1, 0]) {
      const start = performance.now()
      for (let i = 0; i < writesPerSample; i += 1) {
        runs[lane]()
      }
      samples[lane].push((performance.now() - start) / writesPerSample)
    }
  }
  report(label, median(samples[0]), median(samples[1]))
}

for (const live of [Math.min(8, PANE_KEYS), PANE_KEYS]) {
  const { paneKeys, leavesByTab } = makePaneFixture(PANE_KEYS, live)
  measureWorkload(
    `Pane-key remap, 3 maps x ${PANE_KEYS} history keys, ${live} live leaves`,
    [paneKeys, { ...paneKeys }, { ...paneKeys }],
    leavesByTab
  )
}
const { paneKeys, leavesByTab } = makePaneFixture(PANE_KEYS, Math.min(8, PANE_KEYS))
leavesByTab.get('tab-0').set('0', uuid)
measureWorkload(
  'Pane-key remap, one matching legacy key in one of three maps',
  [{ 'tab-0:0': 3, ...paneKeys }, { ...paneKeys }, { ...paneKeys }],
  leavesByTab
)

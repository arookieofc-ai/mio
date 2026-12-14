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

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')

async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        export { runDueAutomations } from './src/main/automations/automation-due-runs'
        export { takingAutomation } from './src/main/automations/automation-trigger-runs'
        export { AutomationWakeGate } from './src/main/automations/dispatch/automation-wake-settle'
        export { AutomationPersistence } from './src/main/persistence/loading-store/automation-state/automation-persistence'
        export { automationProjectionContext } from './src/main/persistence/scheduling-automations/automation-owner-projection'
        export { listAutomationRuns, listAutomationRunsByAutomation, listAutomationRunsPage } from './src/main/persistence/scheduling-automations/automation-run-operations'
      `
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    write: false,
    plugins: ref ? [baselineTypeScriptSource(root, ref)] : []
  })
  const module = { exports: {} }
  const execute = compileFunction(bundle.outputFiles[0].text, [
    'module',
    'exports',
    'require',
    '__filename',
    '__dirname'
  ])
  execute(
    module,
    module.exports,
    createRequire(import.meta.url),
    import.meta.filename,
    import.meta.dirname
  )
  return module.exports
}

const arms = { before: await load(commit), after: await load() }

function sample(waits) {
  const recurring = Math.ceil(waits / 8)
  const automations = Array.from({ length: waits + recurring }, (_, index) => ({
    id: `job-${index}`,
    name: `Watch ${String(index).padStart(5, '0')}`,
    agentId: 'codex',
    workspaceMode: 'existing',
    enabled: index % 11 !== 0,
    on: [{ id: 'watch' }],
    createdAt: index,
    nextRunAt: 100_000,
    once: index >= waits ? undefined : index % 2 ? { by: 200_000 } : {}
  }))
  const automationRuns = automations.flatMap(({ id }, index) =>
    Array.from({ length: index >= waits ? 40 : index % 3 }, (_, offset) => ({
      id: `${id}-${offset}`,
      automationId: id,
      createdAt: index + Math.floor(offset / 2),
      scheduledFor: index + offset,
      trigger: index >= waits ? 'scheduled' : offset ? 'event' : 'manual',
      status: offset && index < waits ? (index % 2 ? 'pending' : 'skipped_missed') : 'completed',
      precheckResult: offset === 1 ? { command: ' verify ', startedAt: 1, completedAt: 5 } : null
    }))
  )
  return { automations, automationRuns, repos: [] }
}

function eventTarget(api, state, id = 'job-2') {
  return api.takingAutomation(new api.AutomationPersistence({ state }), id, {
    occurredAt: 10_000,
    triggerId: 'watch'
  })
}

async function tick(api, state, onRemove) {
  const removed = []
  const store = new api.AutomationPersistence({ state })
  const gate = new api.AutomationWakeGate()
  assert(gate.admits(store))
  await api.runDueAutomations({
    ctx: {
      store,
      once: {
        async remove(id) {
          removed.push(id)
          onRemove?.(id)
        }
      }
    },
    isActive: () => true,
    captureTarget: () => assert.fail('Nothing is due'),
    now: 10_000
  })
  return removed
}

async function checkDeadlines(api) {
  const state = sample(16)
  const store = new api.AutomationPersistence({ state })
  const events = []
  state.automations[16].nextRunAt = 10_000
  state.automations[16].precheck = { command: '  test  ' }
  for (const index of [1, 3, 5, 7, 11]) {
    state.automations[index].once = { by: 10_000 }
  }
  state.automations[4].createdAt = -31 * 86_400_000
  store.getLatestAutomationOccurrence = () => null
  await api.runDueAutomations({
    ctx: {
      store,
      inLane(id, evaluate) {
        if (id === 'job-7') {
          state.automations = state.automations.filter((row) => row.id !== id)
        }
        return evaluate()
      },
      resolveTarget: (row) => row.id,
      describeRefusal: () => null,
      runs: {
        createRun: (row, at, trigger) => ({ id: row.id, at, trigger }),
        advanceNextRun: (id) => events.push(['advance', id])
      },
      dispatch: (row, run) => events.push(['dispatch', row, run]),
      once: {
        remove: (id) => events.push(['remove', id]),
        expire: (row) => events.push(['expire', row])
      }
    },
    isActive: () => true,
    captureTarget: (row) => {
      events.push(['capture', row])
      return row
    },
    now: 10_000
  })
  assert.deepStrictEqual(
    events.map(([kind]) => kind),
    ['dispatch', 'dispatch', 'expire', 'capture', 'advance']
  )
  return events
}

async function check(api) {
  const state = sample(40)
  const original = state.automationRuns
  const ids = ['job-41', 'missing', 'job-2', 'job-40', 'job-41']
  const reads = [await checkDeadlines(api)]
  const definitions = state.automations
  const duplicate = { ...definitions[2], name: 'Another', precheck: { command: ' verify ' } }
  for (const rows of [definitions, [...definitions, duplicate], [], definitions]) {
    state.automations = rows
    const target = eventTarget(api, state)
    if (target) {
      target.name = 'changed'
      target.launchSetup.surface = 'changed'
    }
    reads.push(ids.map((id) => eventTarget(api, state, id)))
  }
  const claim = (id) => ({
    id: `done-${id}`,
    automationId: id,
    trigger: 'event',
    status: 'completed',
    createdAt: 42
  })
  state.automationRuns = [...original, claim('job-3'), claim('job-6')]
  const removed = await tick(api, state, (id) => {
    if (id === 'job-3') {
      state.automationRuns = [...original, claim('job-9')]
    }
  })
  assert.deepStrictEqual(removed, ['job-3', 'job-9'])
  for (const runs of [original, original.slice(2), original.toReversed(), [], original]) {
    state.automationRuns = runs
    const batch = (keys) => [...api.listAutomationRunsByAutomation(state, keys)]
    reads.push(batch([]), batch(ids), batch(['job-41', 'job-41']), batch(['missing']))
    for (const id of ids) {
      const result = api.listAutomationRuns(state, id)
      if (result.length) {
        result[0].status = 'changed'
        result.pop()
      }
      reads.push(api.listAutomationRuns(state, id))
    }
    const projection = api.automationProjectionContext(state, 'runtime', true)
    const first = api.listAutomationRunsPage(state, 'job-40', 3)
    reads.push(
      batch(ids),
      ids.map((id) => projection.usageSummary(id)),
      api.listAutomationRuns(state, ''),
      api.listAutomationRuns(state),
      first,
      api.listAutomationRunsPage(state, 'job-40', 3, first.nextCursor)
    )
  }
  return reads
}

assert.deepStrictEqual(await check(arms.after), await check(arms.before))
const results = []
for (const waits of [16, 300, 1000, 4000]) {
  const fixture = sample(waits)
  const iterations = waits === 16 ? 32 : 1
  const jobs = {
    'event, fresh': eventTarget,
    'event, unchanged': eventTarget,
    'one ID, fresh': (api, state) => api.listAutomationRuns(state, 'job-2'),
    'one ID, unchanged': (api, state) => api.listAutomationRuns(state, 'job-2'),
    'tick, fresh': tick,
    'tick, unchanged': tick
  }
  for (const [name, run] of Object.entries(jobs)) {
    const expected = await run(arms.before, fixture)
    assert.deepStrictEqual(await run(arms.after, fixture), expected)
    const times = { before: [], after: [] }
    for (const pair of schedule) {
      for (const arm of pair) {
        const states = Array.from({ length: iterations }, () =>
          name.endsWith('unchanged')
            ? fixture
            : {
                ...fixture,
                automationRuns: fixture.automationRuns.slice(),
                automations: fixture.automations.slice()
              }
        )
        const start = performance.now()
        let output
        for (const state of states) {
          output = await run(arms[arm], state)
        }
        times[arm].push((performance.now() - start) / iterations)
        assert.deepStrictEqual(output, expected)
      }
    }
    const before = medianBenchmarkSamples(times.before)
    const after = medianBenchmarkSamples(times.after)
    results.push({
      name,
      waits,
      runs: fixture.automationRuns.length,
      beforeMs: before.toFixed(4),
      afterMs: after.toFixed(4),
      speedup: (before / after).toFixed(2)
    })
  }
}
console.log(`${commit} vs working tree, ${process.version}, ${schedule.length} pairs, median ms`)
console.log('In-memory wake check and scheduler, including definition reads and sorting. No I/O.')
console.table(results)

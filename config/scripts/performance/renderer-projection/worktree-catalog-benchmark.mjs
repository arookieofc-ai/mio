import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'
import { createStore } from 'zustand/vanilla'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import {
  baselineTypeScriptSource,
  listBenchmarkModulePaths,
  resolveBenchmarkCommit
} from '../measurement/pinned-benchmark-source.mjs'
import { measureSidebarLineage } from './sidebar-lineage-scenarios.mjs'
import {
  createSidebarBenchmarkClock,
  measureSidebarScroll,
  measureWindowRows,
  verifyWindowRows
} from './sidebar-window-scenarios.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const timestamp = 1_800_000_000_000
const burst = process.argv[4] === 'burst'
const scrolling = process.argv[4] === 'scroll'
const windowRows = process.argv[4] === 'rows' || burst
const entry = `
  ${scrolling ? `export * as viewport from '@/components/sidebar/worktree-list/viewport/virtual-rows'` : ''}
  export { installSettledSortEpoch } from '@/store/slices/ui/settled-sort-epoch'
  export { createUpdateWorktreesMeta } from '@/store/slices/worktrees/metadata/update-worktrees-meta'
  export { applyWorktreeUpdates } from '@/store/slices/worktrees/metadata/worktree-meta-update-application'
  export * as catalog from '@/store/slices/worktrees/listing/worktree-catalog-index'
  export { createBumpWorktreeActivity } from '@/store/slices/worktrees/session/worktree-activity-bump'
  export { patchWorktreeSortOrderBatch } from '@/store/slices/worktrees/listing/worktree-sort-order-patch'
  export { createUpdateWorktreeGitIdentity } from '@/store/slices/worktrees/metadata/worktree-git-identity-update'
  export { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
  export { findIndexedDetectedWorktrees, resolveIndexedWorktreeOwner,
    findIndexedWorktreeOwnerForHost } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
  export { getIndexedAllWorktrees, getIndexedWorktreeMap, getIndexedWorktreeById }
    from '@/store/slices/worktrees/listing/worktree-catalog-index'
  export { selectSidebarChildrenByParentIdentity, selectSidebarLineageParentIdentities }
    from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
  export * as surfaces from '@/components/terminal/workspace-mounting/workspace-surface-projection'
  export { getWorkspacePath } from '@/components/terminal-pane/account-restart/detached/detached-pane-restart-spawn-context'
`

async function load(commit) {
  const planner =
    'src/renderer/src/components/sidebar/worktree-list/listing/window-sidebar-row-plan.ts'
  const recent =
    'src/renderer/src/components/sidebar/worktree-list/listing/recent-worktree-order.ts'
  const pinned =
    windowRows && commit ? listBenchmarkModulePaths(root, commit, [planner, recent]) : null
  const hasPlanner = windowRows && (!pinned || pinned.has(planner))
  const hasRecent = windowRows && (!pinned || pinned.has(recent))
  const contents = windowRows
    ? `${entry}
      export { planSidebarRows } from './src/shared/sidebar-list/sidebar-row-plan'
      export { getWorktreeHostIdentity } from './src/shared/worktree/host-qualified-identity'
      export * as visibility from '@/components/sidebar/worktree-list/listing/compute-visible-worktrees'
      export * as layout from '@/components/sidebar/worktree-list/listing/render-row'
      export * as navigation from '@/components/sidebar/worktree-list/navigation/worktree-sidebar-row-preference'
      export { buildLineageRowProjection } from '@/components/sidebar/worktree-list/listing/lineage-row-projection'
      export { getWorktreeDragIndexes } from '@/components/sidebar/worktree-list/drag/groups'
      export { indexHiddenProjects } from './src/shared/project/catalog/hidden-projects'
      export { NO_WORKSPACE_ROW_FILTERS } from './src/shared/workspace-view/workspace-row-filters'
      export { rankWorktreesForSort, NO_LIVE_SMART_SORT_SOURCES } from './src/shared/sidebar-list/sorting/smart-sort'
      ${
        hasRecent
          ? `export { createRecentWorktreeOrder } from './${recent}'
      export { indexSortedWorktrees } from '@/components/sidebar/worktree-list/listing/visible-worktree-indexes'`
          : ''
      }
      ${hasPlanner ? `export { createWindowSidebarRowPlanner } from './${planner}'` : ''}`
    : entry
  const bundle = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' },
    bundle: true,
    metafile: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    alias: { '@': resolve(root, 'src/renderer/src') },
    define: { 'import.meta.env': '{"DEV":false,"PROD":true,"VITE_EXPOSE_STORE":"false"}' },
    plugins: [
      {
        name: 'defer-dynamic-imports',
        setup(builder) {
          if (windowRows) {
            builder.onResolve({ filter: /^@\/store$/ }, ({ importer }) =>
              importer.endsWith('lineage-row-projection.ts')
                ? { path: 'store', namespace: 'projection' }
                : undefined
            )
            builder.onLoad({ filter: /.*/, namespace: 'projection' }, () => ({
              contents: 'export const useAppStore = () => { throw Error("unexpected store read") }'
            }))
          }
          builder.onResolve({ filter: /.*/ }, (args) =>
            args.kind === 'dynamic-import' ? { path: args.path, external: true } : undefined
          )
        }
      },
      ...(commit ? [baselineTypeScriptSource(root, commit)] : [])
    ]
  })
  const inputs = Object.keys(bundle.metafile.inputs)
  assert.equal(inputs.includes(planner), hasPlanner)
  assert.equal(inputs.includes(recent), hasRecent)
  for (const name of [
    'settled-sort-epoch',
    'worktree-catalog-index',
    'worktree-runtime-owner-index',
    'cross-store-lineage-parents',
    'worktree-sort-order-patch',
    'worktree-git-identity-update',
    'worktree-meta-update-application',
    'detached-pane-restart-spawn-context',
    'workspace-surface-projection'
  ]) {
    assert(
      inputs.some((path) => path.endsWith(`/${name}.ts`)),
      `Missing benchmark input: ${name}`
    )
  }
  const module = { exports: {} }
  const calls = []
  const browser = {
    api: { worktrees: { updateMeta: async (params) => void calls.push(params) } },
    addEventListener() {},
    removeEventListener() {}
  }
  const { Clock, scheduleDeadline, cancelDeadline, settle } = createSidebarBenchmarkClock(timestamp)
  const run = compileFunction(bundle.outputFiles[0].text, [
    'module',
    'exports',
    'require',
    'window',
    'Date',
    'setTimeout',
    'clearTimeout'
  ])
  run(
    module,
    module.exports,
    createRequire(import.meta.url),
    browser,
    Clock,
    burst ? scheduleDeadline : setTimeout,
    burst ? cancelDeadline : clearTimeout
  )
  const api = module.exports
  return {
    ...api,
    calls,
    now: Clock.now,
    settle: burst ? settle : undefined
  }
}

function fixture(total, width, count) {
  const repos = []
  const worktreesByRepo = {}
  const detectedWorktreesByRepo = {}
  const ids = []
  for (let repo = 0; repo < total; repo++) {
    const repoId = `repo-${repo}`
    repos.push({ id: repoId, path: `/repo/${repo}`, executionHostId: 'local', connectionId: null })
    const rows = Array.from({ length: width }, (_, index) => {
      const path = `/repo/${repo}/checkout-${index}`
      const id = `${repoId}::${path}`
      ids.push(id)
      return {
        repoId,
        id,
        path,
        hostId: 'local',
        branch: `refs/heads/work-${index}`,
        displayName: `work-${index}`,
        comment: '',
        lastActivityAt: 0,
        sortOrder: index,
        isPinned: false,
        isUnread: false
      }
    })
    worktreesByRepo[repoId] = rows
    detectedWorktreesByRepo[repoId] = {
      repoId,
      authoritative: true,
      source: 'git',
      worktrees: rows.map((row) => ({
        ...row,
        ownership: 'mio-managed',
        visible: true,
        selectedCheckout: false
      }))
    }
  }
  const state = {
    repos,
    worktreesByRepo,
    detectedWorktreesByRepo,
    folderWorkspaces: [],
    projectGroups: [],
    sortEpoch: 1,
    sortOrderEpoch: 1,
    activeWorktreeId: ids[0],
    settings: {},
    runtimeEnvironments: []
  }
  const updates = Array.from({ length: count }, (_, index) => ({
    worktreeId: ids[(index * 37) % ids.length],
    executionHostId: 'local',
    updates: { sortOrder: index + 500 }
  }))
  return { ids, state, updates }
}

function verifyCatalogForks(api) {
  const { state, ids } = fixture(2, 4, 0)
  const rootCatalog = state.worktreesByRepo
  const original = api.getIndexedWorktreeMap(rootCatalog)
  const first = api.applyWorktreeUpdates(rootCatalog, ids[1], { comment: 'first' })
  const second = api.applyWorktreeUpdates(first, ids[2], { comment: 'second' })
  const left = api.applyWorktreeUpdates(second, ids[5], { comment: 'left' })
  const leftView = api.getIndexedWorktreeMap(left)
  const right = api.applyWorktreeUpdates(first, ids[5], { comment: 'right' })
  const latest = api.applyWorktreeUpdates(left, ids[5], { comment: 'latest' })
  assert.equal(original.get(ids[1]).comment, '')
  assert.equal(leftView.get(ids[5]).comment, 'left')
  assert.equal(api.getIndexedWorktreeMap(right).get(ids[2]).comment, '')
  assert.equal(api.getIndexedWorktreeMap(right).get(ids[5]).comment, 'right')
  assert.equal(api.getIndexedWorktreeMap(latest).get(ids[5]).comment, 'latest')
  for (const catalog of [latest, right, left, second, first, rootCatalog]) {
    const view = api.getIndexedWorktreeMap(catalog)
    const rows = Object.values(catalog).flat()
    assert.equal(view.size, ids.length)
    assert.equal(view.has('missing'), false)
    assert.equal(view.get('missing'), undefined)
    assert.deepEqual([...view.keys()], ids)
    assert.deepEqual([...view.values()], rows)
    assert.deepEqual([...view.entries()], [...view])
    let position = 0
    view.forEach(function (row, key, owner) {
      assert.equal(this, catalog)
      assert.equal(owner, view)
      assert.equal(row, rows[position++])
      assert.equal(view.get(key), row)
      assert(view.has(key))
    }, catalog)
    assert.equal(position, rows.length)
    assert.deepEqual(
      [...view],
      rows.map((row) => [row.id, row])
    )
    assert.equal(view, api.getIndexedWorktreeMap(catalog))
  }
}

function verifyHostCollisions(api) {
  const { state, ids } = fixture(1, 1, 0)
  const rows = state.worktreesByRepo['repo-0']
  const remote = { ...rows[0], hostId: 'remote', path: '/remote' }
  const local = { ...rows[0], path: '/local-new' }
  const remoteNew = { ...remote, path: '/remote-new' }
  rows.push(remote, local, remoteNew)
  assert.equal(api.getWorkspacePath(state, ids[0]), local.path)
  assert.equal(api.getWorkspacePath(state, 'missing'), null)
  const view = api.getIndexedWorktreeMap(state.worktreesByRepo)
  assert.equal(view.size, 1)
  assert.equal(view.get(ids[0]), local)
  assert.deepEqual(api.getIndexedAllWorktrees(state.worktreesByRepo), [local, remoteNew])
  assert.equal(api.getWorkspacePath(state, ids[0]), local.path)
}

function measureHostCopies(api, state, updates, action) {
  let catalog = state.worktreesByRepo
  const rows = catalog['repo-0']
  const [first] = rows
  const peer = { ...first, hostId: 'runtime:peer' }
  if (action === 'twins') {
    rows.splice(1, 0, peer)
  } else {
    rows.splice(1, 0, peer, { ...first, comment: 'latest' }, { ...peer, comment: 'peer' })
  }
  const original = api.getIndexedAllWorktrees(catalog)
  const originalView = api.getIndexedWorktreeMap(catalog)
  const observations = []
  const start = performance.now()
  for (const [index, update] of updates.entries()) {
    const id = index % 3 === 0 ? first.id : update.worktreeId
    const host = index % 2 === 0 ? 'local' : 'runtime:peer'
    catalog = api.applyWorktreeUpdates(
      catalog,
      id,
      update.updates,
      id === first.id ? host : 'local'
    )
    const all = api.getIndexedAllWorktrees(catalog)
    const byId = api.getIndexedWorktreeMap(catalog)
    observations.push([all[0], all[1], byId.get(id), byId.get(first.id), all.at(-1)])
  }
  const elapsed = performance.now() - start
  const all = api.getIndexedAllWorktrees(catalog)
  const view = api.getIndexedWorktreeMap(catalog)
  assert.equal(originalView.get(first.id), original[0])
  assert.equal(original[0].sortOrder, 0)
  assert.equal(original[1].sortOrder, 0)
  assert.equal(view.size, all.length - 1)
  assert.equal(view.get(first.id), all[0])
  assert.deepEqual([...view.values()], [all[0], ...all.slice(2)])
  assert.deepEqual(
    [...view.keys()],
    [...view.values()].map((row) => row.id)
  )
  const entries = []
  view.forEach((row, key, owner) => {
    assert.equal(owner, view)
    assert.equal(row, view.get(key))
    entries.push([key, row])
  })
  assert.deepEqual(entries, [...view])
  assert.deepEqual(
    entries,
    [all[0], ...all.slice(2)].map((row) => [row.id, row])
  )
  assert.deepEqual(api.catalog.getIndexedWorktreesById(catalog, first.id), all.slice(0, 2))
  return { elapsed, next: catalog, projection: { all, observations } }
}

function subscribe(api, store, action) {
  let input
  let result
  function onChange(state) {
    const { worktreesByRepo, activeWorktreeId, folderWorkspaces } = state
    if (action === 'workspace-path') {
      result = api.getWorkspacePath(state, activeWorktreeId)
    } else if (action === 'active') {
      result = api.getIndexedWorktreeById(worktreesByRepo, activeWorktreeId)
    } else if (action === 'list') {
      result = api.getIndexedAllWorktrees(worktreesByRepo)
    } else if (action === 'catalog') {
      const byId = api.getIndexedWorktreeMap(worktreesByRepo)
      result = {
        all: api.getIndexedAllWorktrees(worktreesByRepo),
        byId,
        active: byId.get(activeWorktreeId)
      }
    } else {
      const next = api.surfaces.getWorktreeSurfaces
        ? api.surfaces.getWorktreeSurfaces(worktreesByRepo)
        : api.getIndexedWorktreeMap(worktreesByRepo)
      if (next !== input) {
        input = next
        result = api.surfaces.projectWorkspaceSurfaces({
          worktreeSurfaces: next,
          worktreesById: next,
          folderWorkspaces,
          activeWorkspaceId: null,
          activeWorkspaceResolvedHostId: null
        })
      }
    }
  }
  onChange(store.getState())
  store.subscribe(onChange)
  return () => result
}

async function measure(api, size, action) {
  if (scrolling) {
    return measureSidebarScroll(api.viewport, size, action === 'scroll-hosts')
  }
  const { ids, state, updates } = fixture(...size)
  if (action === 'twins' || action === 'repeated') {
    return measureHostCopies(api, state, updates, action)
  }
  if (windowRows) {
    return measureWindowRows(api, state, updates, action)
  }
  if (action.startsWith('sidebar-')) {
    return measureSidebarLineage(api, state, updates, action)
  }
  const store = createStore(() => state)
  const batch = api.createUpdateWorktreesMeta(store.setState, store.getState)
  const stamp = api.createBumpWorktreeActivity(store.setState, store.getState)
  const settling = action === 'settled' || action === 'settled-list'
  if (settling) {
    api.installSettledSortEpoch(store)
    store.setState({ sortBy: 'recent', sortEpoch: state.sortEpoch + 1 })
    assert.equal(store.getState().settledSortEpoch, state.sortEpoch + 1)
  }
  const view = action === 'settled-list' ? 'list' : action
  const projection = ['active', 'list', 'catalog', 'workspace-path', 'surfaces'].includes(view)
    ? subscribe(api, store, view)
    : null
  const reads =
    action === 'lookup' || action === 'resolve' ? Array.from({ length: ids.length * 2 }) : null
  if (action === 'duplicates') {
    for (const rows of Object.values(state.worktreesByRepo)) {
      const repeated = rows.map((row) => ({ ...row, comment: 'new' }))
      rows.push(...repeated)
    }
  }
  api.calls.length = 0
  const start = performance.now()
  if (action === 'batch') {
    await batch(updates)
  } else if (action === 'individual') {
    for (const update of updates) {
      await batch([update])
    }
  } else if (action === 'activity' || settling || projection) {
    for (const update of updates) {
      stamp(update.worktreeId)
    }
  } else if (action === 'duplicates') {
    api.getIndexedAllWorktrees(state.worktreesByRepo)
  } else if (action === 'lookup') {
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]
      reads[index * 2] = api.findKnownWorktreeById(state, id)
      reads[index * 2 + 1] = api.findIndexedDetectedWorktrees(
        state.detectedWorktreesByRepo,
        id,
        'local'
      )[0]
    }
  } else {
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index]
      reads[index * 2] = api.resolveIndexedWorktreeOwner(state.worktreesByRepo, id).owner
      reads[index * 2 + 1] = api.findIndexedWorktreeOwnerForHost(state.worktreesByRepo, id, 'local')
    }
  }
  const elapsed = performance.now() - start
  const next = store.getState()
  if (settling) {
    assert.equal(next.settledSortEpoch, state.sortEpoch + 1)
    assert(next.sortEpoch > next.settledSortEpoch)
    store.setState({ sortBy: 'manual' })
    assert.equal(store.getState().settledSortEpoch, next.sortEpoch)
  }
  let observed = reads ?? projection?.()
  if (reads) {
    for (let index = 0; index < ids.length; index++) {
      assert.equal(reads[index * 2].id, ids[index])
      assert.equal(reads[index * 2 + 1].id, ids[index])
      if (action === 'resolve') {
        assert.equal(reads[index * 2], reads[index * 2 + 1])
      }
    }
  } else if (action === 'duplicates') {
    const rows = api.getIndexedAllWorktrees(next.worktreesByRepo)
    assert.equal(rows.length, ids.length)
    assert(rows.every((row, index) => row.id === ids[index] && row.comment === 'new'))
  } else {
    assert.equal(api.calls.length, updates.length)
    if (action === 'workspace-path') {
      assert.equal(observed, state.worktreesByRepo['repo-0'][0].path)
    }
    const list = view === 'list'
    if (list || action === 'catalog') {
      const rows = list ? projection() : projection().all
      const expected = Object.values(next.worktreesByRepo).flat()
      assert.equal(rows.length, expected.length)
      assert(rows.every((row, index) => row === expected[index]))
      if (!list) {
        const { byId, active } = projection()
        assert.equal(active, expected[0])
        assert(expected.every((row) => byId.get(row.id) === row))
        observed = { all: rows, entries: [...byId] }
      }
    }
    for (const { worktreeId, updates: changes } of updates) {
      const field = action === 'activity' || settling || projection ? 'lastActivityAt' : 'sortOrder'
      const expected = field === 'lastActivityAt' ? timestamp : changes.sortOrder
      assert.equal(api.findKnownWorktreeById(next, worktreeId)[field], expected)
      assert.equal(
        api.findIndexedDetectedWorktrees(next.detectedWorktreesByRepo, worktreeId)[0][field],
        expected
      )
    }
  }
  return { elapsed, next, calls: [...api.calls], projection: observed }
}

const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const implementations = { before: await load(commit), after: await load() }
if (windowRows) {
  verifyWindowRows(implementations, fixture)
}
for (const api of Object.values(implementations)) {
  verifyCatalogForks(api)
  verifyHostCollisions(api)
}
const results = []
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, local persistence stub${burst ? ', includes sort deadline callback without timer wait' : ''}`
)
const sidebar = process.argv[4] === 'sidebar'
const hosts = process.argv[4] === 'hosts'
const settling = process.argv[4] === 'settled'
const views = ['catalog', 'workspace-path']
const sizes = windowRows
  ? [
      [80, 10, 16],
      [500, 20, 12]
    ]
  : sidebar || hosts || settling
    ? [
        [80, 10, 30],
        [500, 20, 50]
      ]
    : [
        [2, 5, 5],
        [80, 10, 30],
        [1, 2000, 400],
        [1000, 2, 500],
        [500, 20, 500]
      ]
const actions = windowRows
  ? ['manual', 'recent', 'nested']
  : settling
    ? ['settled', 'settled-list']
    : hosts
      ? ['twins', 'repeated', 'sidebar-twins']
      : sidebar
        ? [
            'sidebar-flat',
            'sidebar-nested',
            'sidebar-folder',
            'sidebar-dense',
            'sidebar-burst',
            'sidebar-sort',
            'sidebar-branch',
            'sidebar-probe'
          ]
        : [
            'batch',
            'individual',
            'activity',
            'lookup',
            'resolve',
            'duplicates',
            'active',
            'list',
            ...views,
            'surfaces'
          ]
const scrollSizes = [
  [8, 5, 1000],
  [80, 10, 1000],
  [500, 20, 1000],
  [5000, 2, 1000]
]
for (const size of scrolling ? scrollSizes : sizes) {
  for (const action of scrolling ? ['scroll', 'scroll-hosts'] : actions) {
    if (process.argv[4] === 'views' && !views.includes(action)) {
      continue
    }
    const samples = { before: [], after: [] }
    const runPair = async (arms, timed) => {
      const pair = {}
      for (const arm of arms) {
        pair[arm] = await measure(implementations[arm], size, action)
        if (timed) {
          samples[arm].push(pair[arm].elapsed)
        }
      }
      assert.deepStrictEqual(pair.after.next, pair.before.next)
      assert.deepStrictEqual(pair.after.calls, pair.before.calls)
      assert.deepStrictEqual(pair.after.projection, pair.before.projection)
    }
    await runPair(schedule[0], false)
    await runPair(schedule[1], false)
    for (const arms of schedule) {
      await runPair(arms, true)
    }
    const before = medianBenchmarkSamples(samples.before)
    const after = medianBenchmarkSamples(samples.after)
    results.push({
      action,
      repos: size[0],
      rows:
        size[0] * size[1] * (action === 'duplicates' ? 2 : 1) +
        (action === 'twins' ? 1 : action === 'repeated' ? 3 : action === 'sidebar-twins' ? 2 : 0),
      count:
        action === 'duplicates'
          ? 1
          : action === 'lookup' || action === 'resolve'
            ? size[0] * size[1]
            : size[2],
      beforeMs: before.toFixed(3),
      afterMs: after.toFixed(3),
      speedup: (before / after).toFixed(2)
    })
  }
}
console.table(results)

import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createStore } from 'zustand/vanilla'

export function measureSidebarScroll(api, [repos, width, count], withHosts) {
  const rows = []
  const hostWidth = Math.ceil(repos / 4)
  for (let repo = 0; repo < repos; repo++) {
    if (withHosts && repo % hostWidth === 0) {
      rows.push({ type: 'host-header', hostId: `host-${repo}` })
    }
    rows.push({ type: 'header', key: `repo:${repo}`, projectGroupDepth: 0 })
    for (let index = 0; index < width; index++) {
      rows.push({ type: 'item' })
    }
  }
  let offset = 0
  const items = rows.map((_row, index) => {
    const start = offset
    offset += api.estimateRenderRowSize(rows, index, 0, null)
    return { index, start, size: offset - start }
  })
  const ranges = Array.from({ length: count }, (_, step) => {
    const startIndex = Math.floor((step * (rows.length - 8)) / count)
    return { startIndex, endIndex: startIndex + 7, overscan: 10, count: rows.length }
  })
  const start = performance.now()
  const stickyHeaderIndexes = api.getStickyHeaderIndexes(rows)
  const projection = ranges.map((range, step) => {
    const indexes = api.extractWorktreeVirtualRowIndexes({ rows, range, stickyHeaderIndexes })
    const active = api.getActiveStickyIndexesForScroll({
      rows,
      stickyHeaderIndexes,
      rangeStartIndex: range.startIndex,
      scrollOffset: items[range.startIndex].start + (step % items[range.startIndex].size),
      virtualItems: indexes.map((index) => items[index])
    })
    return { indexes, active }
  })
  return { elapsed: performance.now() - start, projection }
}

export function createSidebarBenchmarkClock(timestamp) {
  let now = timestamp
  let pending
  class Clock extends Date {
    static now() {
      return now
    }
  }
  return {
    Clock,
    scheduleDeadline(callback, delay) {
      assert(!pending)
      pending = { callback, delay }
      return pending
    },
    cancelDeadline(timer) {
      if (timer === pending) {
        pending = undefined
      }
    },
    settle() {
      assert(pending)
      const { callback, delay } = pending
      pending = undefined
      now += delay
      callback()
      now = timestamp
    }
  }
}

function rowInputs(api, state, action) {
  const repos = state.repos.map((repo) => ({ ...repo, displayName: repo.id }))
  const lineageById = {}
  if (action === 'nested') {
    const [parent, child] = state.worktreesByRepo['repo-0']
    parent.instanceId = 'parent'
    child.instanceId = 'child'
    lineageById[child.id] = {
      worktreeId: child.id,
      worktreeInstanceId: child.instanceId,
      parentWorktreeId: parent.id,
      parentWorktreeInstanceId: parent.instanceId
    }
  }
  return {
    groupBy: 'repo',
    sortBy: 'recent',
    projectOrderBy: action === 'recent' ? 'recent' : 'manual',
    repoMap: new Map(repos.map((repo) => [repo.id, repo])),
    repoOrder: new Map(repos.map((repo, index) => [repo.id, index])),
    hiddenProjects: api.indexHiddenProjects(repos, 'local'),
    lineageById,
    nestLineage: true,
    workspaceStatuses: [],
    projectGroups: state.projectGroups,
    pendingCreations: [],
    folderWorkspaces: state.folderWorkspaces,
    placeholderRepoIds: new Set(),
    importedWorktreesByRepo: new Map(),
    newExternalWorktreesInboxByRepo: new Map(),
    defaultHostId: 'local',
    pinnedDisplayPolicy: 'single-location',
    filterRepoIds: []
  }
}

function createPlanner(api, inputs) {
  return (
    api.createWindowSidebarRowPlanner?.(inputs) ??
    ((worktrees, worktreeMap) => api.planSidebarRows({ ...inputs, worktrees, worktreeMap }))
  )
}

function verifyRowIndex(actual, expected) {
  assert.equal(actual.size, expected.size)
  assert.deepStrictEqual([...actual], [...expected])
  for (const [key, value] of expected) {
    assert(actual.has(key))
    assert.equal(actual.get(key), value)
  }
}

function verifySelectionOrder({ before, after }, rows, policy) {
  const layout = after.layout.getSidebarLayoutRows(rows)
  const projection = after.buildLineageRowProjection(layout, 'repo', true)
  const original = before.buildLineageRowProjection(rows, 'repo', true)
  assert.deepStrictEqual(projection.frames, original.frames)
  assert.deepStrictEqual(projection.rowKeys, rows.map(before.layout.getRenderRowKey))
  verifyRowIndex(projection.rowIndexByKey, original.rowIndexByKey)
  const drag = after.getWorktreeDragIndexes(layout)
  const originalDrag = before.getWorktreeDragIndexes(rows)
  verifyRowIndex(drag.groupKeyByRowKey, originalDrag.groupKeyByRowKey)
  verifyRowIndex(drag.groupIndexByRowKey, originalDrag.groupIndexByRowKey)
  const order = after.navigation.getSidebarSelectionOrder(layout, policy)
  const rendered = before.navigation.getRenderedWorkspaceRowsInSidebarOrder(rows, policy)
  const identities = rendered.map(({ worktree }) => before.getWorktreeHostIdentity(worktree))
  const chips = new Map()
  for (const row of rows) {
    if (row.type === 'item' && row.lineageGroupKey && row.lineageChildCount > 0) {
      chips.set(before.getWorktreeHostIdentity(row.worktree), row.lineageGroupKey)
    }
  }
  assert.deepStrictEqual(order.ids, [...new Set(rendered.map(({ worktree }) => worktree.id))])
  assert.deepStrictEqual(order.identities, [...new Set(identities)])
  assert.deepStrictEqual([...order.indexByKey.keys()], [...new Set(identities)])
  assert.equal(order.targets.length, rendered.length)
  for (const [index, { worktree }] of rendered.entries()) {
    const identity = identities[index]
    const row = rows[order.indexByKey.get(identity)]
    if (row.type === 'item') {
      assert.equal(row.worktree, worktree)
    } else {
      assert.equal(row.type, 'folder-workspace')
      assert.equal(`folder:${row.folderWorkspace.id}`, worktree.id)
    }
    const target = order.targets[index]
    assert.equal(target.id, worktree.id)
    assert.equal(target.executionHostId, worktree.hostId)
    assert.equal(target.lineageGroupKey, chips.get(identity))
  }
}

function verifyPlan(implementations, actual, expected, collapseStates, policy) {
  const { sections, bySection, preferredByIdentity } = actual.occurrencePlan
  const reference = expected.occurrencePlan
  assert.deepStrictEqual(sections, reference.sections)
  assert.deepStrictEqual([...bySection], [...reference.bySection])
  assert.deepStrictEqual([...preferredByIdentity], [...reference.preferredByIdentity])
  for (const [identity, occurrence] of preferredByIdentity) {
    if (!occurrence.row.id.startsWith('folder:')) {
      assert.equal(occurrence.row, reference.preferredByIdentity.get(identity).row)
    }
    assert(bySection.get(occurrence.sectionKey).includes(occurrence))
  }
  for (const collapsed of collapseStates) {
    const rows = actual.render(collapsed)
    const baseline = expected.render(collapsed)
    assert.deepStrictEqual(rows, baseline)
    verifySelectionOrder(implementations, rows, policy)
    for (const [index, row] of rows.entries()) {
      if (row.type !== 'item') {
        continue
      }
      assert.equal(row.worktree, baseline[index].worktree)
      assert.equal(row.worktree, row.occurrence.row)
      assert(bySection.get(row.sectionKey).includes(row.occurrence))
    }
  }
}

function verifyRecentLineage({ before, after }, fixture, samePath) {
  const { state } = fixture(4, 3, 0)
  if (samePath) {
    state.repos[1].path = state.repos[0].path
  }
  const inputs = rowInputs(after, state, 'nested')
  inputs.projectOrderBy = 'recent'
  inputs.pinnedDisplayPolicy = 'duplicate-in-groups'
  inputs.pendingCreations = [{ repoId: 'repo-0', creationId: 'pending' }]
  inputs.importedWorktreesByRepo.set('repo-0', {
    repo: state.repos[0],
    hiddenWorktrees: [state.detectedWorktreesByRepo['repo-0'].worktrees[0]]
  })
  let catalog = state.worktreesByRepo
  const [parent, child] = catalog['repo-0']
  parent.isPinned = true
  catalog['repo-1'][0].lastActivityAt = 50
  catalog['repo-2'][0].lastActivityAt = 25
  const plan = createPlanner(after, inputs)
  const collapsed = new Set(['repo:repo-2'])
  for (let iteration = 0; iteration < (samePath ? 6 : 270); iteration++) {
    const row = iteration % 2 ? child : parent
    const updates = { lastActivityAt: iteration % 4 < 2 ? 100 : 0, isUnread: iteration % 3 === 1 }
    catalog = after.applyWorktreeUpdates(catalog, row.id, updates, 'local')
    const worktrees = after.getIndexedAllWorktrees(catalog)
    const actual = plan(worktrees, after.getIndexedWorktreeMap(catalog), worktrees)
    const expected = before.planSidebarRows({
      ...inputs,
      worktrees,
      worktreeMap: before.getIndexedWorktreeMap(catalog)
    })
    verifyPlan({ before, after }, actual, expected, [collapsed], inputs.pinnedDisplayPolicy)
  }
}

export function verifyWindowRows({ before, after }, fixture) {
  for (const samePath of [false, true]) {
    verifyRecentLineage({ before, after }, fixture, samePath)
  }
  const expanded = new Set()
  const collapseStates = [
    expanded,
    new Set(['pinned', 'repo:repo-1']),
    new Set(['project-group:group']),
    expanded
  ]
  for (const action of ['manual', 'recent', 'nested', 'folders', 'twins']) {
    const { state, ids } = fixture(3, 8, 0)
    const root = state.worktreesByRepo
    const [first, second] = root['repo-0']
    first.isPinned = action !== 'manual' && action !== 'recent'
    second.isMainWorktree = true
    if (action === 'twins') {
      root['repo-0'].push({ ...first, hostId: 'runtime:peer', path: '/peer' }, { ...second })
    }
    if (action === 'folders') {
      state.projectGroups = [{ id: 'group', name: 'Group', sortOrder: 0, executionHostId: 'local' }]
      state.repos[0].projectGroupId = 'group'
      state.repos[1].hiddenAt = 100
      state.folderWorkspaces = [
        {
          id: 'desk',
          projectGroupId: 'group',
          name: 'Desk',
          folderPath: '/desk',
          executionHostId: 'local',
          sortOrder: 0
        }
      ]
    }
    const inputs = rowInputs(after, state, action)
    if (action === 'folders') {
      inputs.lineageParentIdentities = new Map([
        [after.getWorktreeHostIdentity(root['repo-1'][1]), 'local|folder:desk']
      ])
    }
    const patch = (catalog, index, fields, host = 'local') =>
      after.applyWorktreeUpdates(catalog, ids[index], fields, host)
    const one = patch(root, 0, { lastActivityAt: 100 })
    const two = patch(one, 1, { isUnread: true })
    const batch = patch(patch(two, 9, { lastActivityAt: 110 }), 16, { lastActivityAt: 120 })
    const fork = patch(one, 0, { lastActivityAt: 130 }, 'runtime:peer')
    const renamed = patch(batch, 1, { displayName: 'updated' })
    const archived = patch(renamed, 3, { isArchived: true })
    const pinned = patch(archived, 8, { isPinned: true })
    for (const pinnedDisplayPolicy of ['single-location', 'duplicate-in-groups']) {
      const options = { ...inputs, pinnedDisplayPolicy }
      const plan = createPlanner(after, options)
      const retained = []
      for (const catalog of [root, one, two, batch, fork, two, renamed, archived, pinned, root]) {
        const worktrees = after.getIndexedAllWorktrees(catalog).filter((row) => !row.isArchived)
        const worktreeMap = before.getIndexedWorktreeMap(catalog)
        const orders =
          catalog === pinned || catalog === batch
            ? [worktrees, worktrees.toReversed(), worktrees.slice(0, 5)]
            : [worktrees]
        for (const rows of orders) {
          const actual = plan(
            rows,
            after.getIndexedWorktreeMap(catalog),
            after.getIndexedAllWorktrees(catalog)
          )
          const expected = before.planSidebarRows({ ...options, worktrees: rows, worktreeMap })
          verifyPlan({ before, after }, actual, expected, collapseStates, pinnedDisplayPolicy)
          retained.push([actual, expected])
        }
      }
      for (const [actual, expected] of retained) {
        verifyPlan({ before, after }, actual, expected, [expanded], pinnedDisplayPolicy)
      }
    }
  }
}

function createRankReader(api, repoMap) {
  const recent = api.createRecentWorktreeOrder?.(repoMap)
  return (all) => {
    if (!api.settle) {
      return all.map(api.getWorktreeHostIdentity)
    }
    if (recent) {
      return api.indexSortedWorktrees(all, recent(all, api.now()))
    }
    return api
      .rankWorktreesForSort({
        worktrees: all.filter((row) => !row.isArchived),
        sortBy: 'recent',
        latched: false,
        repoMap,
        now: api.now(),
        sources: api.NO_LIVE_SMART_SORT_SOURCES
      })
      .sorted.map(api.getWorktreeHostIdentity)
  }
}

export function measureWindowRows(api, state, updates, action) {
  const inputs = rowInputs(api, state, action)
  const options = {
    ...api.NO_WORKSPACE_ROW_FILTERS,
    showSleepingWorkspaces: true,
    worktreeIdsWithLiveAgent: new Set(),
    tabsByWorktree: null,
    ptyIdsByTabId: null,
    pairedDeviceIdsByEnvironment: new Map(),
    repoMap: inputs.repoMap,
    hiddenProjects: inputs.hiddenProjects,
    workspaceHostScope: 'all',
    visibleWorkspaceHostIds: null,
    defaultHostId: 'local',
    worktreeLineageById: inputs.lineageById,
    sortedByHostIdentity: true
  }
  const rank = createRankReader(api, inputs.repoMap)
  const plan = createPlanner(api, inputs)
  const collapsed = new Set()
  const store = createStore(() => state)
  if (api.settle) {
    api.installSettledSortEpoch(store)
    store.setState({ sortBy: 'recent', sortEpoch: state.sortEpoch + 1 })
  }
  const bump = api.createBumpWorktreeActivity(store.setState, store.getState)
  let epoch
  let ranks
  let select
  let layout
  let projection
  let drag
  let latest
  let rows
  const read = ({ worktreesByRepo, settledSortEpoch }) => {
    const all = api.getIndexedAllWorktrees(worktreesByRepo)
    if (!select || epoch !== settledSortEpoch) {
      epoch = settledSortEpoch
      ranks = rank(all)
      select =
        api.visibility.createVisibleWorktreeSelector?.(ranks, options) ??
        ((catalog) => api.visibility.computeVisibleWorktrees(catalog, ranks, options))
    }
    latest = plan(select(worktreesByRepo), api.getIndexedWorktreeMap(worktreesByRepo), all)
    rows = latest.render(collapsed)
    if (api.settle) {
      const next = api.layout.getSidebarLayoutRows?.(rows) ?? rows
      if (next !== layout) {
        layout = next
        projection = api.buildLineageRowProjection(layout, 'repo', true)
        drag = api.getWorktreeDragIndexes(layout)
      }
    }
  }
  read(store.getState())
  const initial = rows
  store.subscribe(read)
  api.calls.length = 0
  const start = performance.now()
  for (const { worktreeId } of updates) {
    bump(worktreeId)
  }
  api.settle?.()
  const elapsed = performance.now() - start
  const next = store.getState()
  if (api.settle) {
    assert.equal(epoch, next.sortEpoch)
  }
  const current = api.getIndexedWorktreeMap(next.worktreesByRepo)
  for (const row of initial) {
    if (row.type === 'item') {
      assert.equal(row.worktree.lastActivityAt, 0)
    }
  }
  for (const row of rows) {
    if (row.type !== 'item') {
      continue
    }
    assert.equal(row.worktree, current.get(row.worktree.id))
    assert.equal(row.occurrence.row, row.worktree)
  }
  assert.equal(latest.occurrencePlan.preferredByIdentity.size, ranks.length)
  assert.equal(api.calls.length, updates.length)
  const indexes = projection && {
    keys: [...projection.rowIndexByKey],
    frames: projection.frames,
    groups: [...drag.groupKeyByRowKey],
    positions: [...drag.groupIndexByRowKey]
  }
  return {
    elapsed,
    next,
    calls: [...api.calls],
    projection: { rows, ranks, indexes, ...latest.occurrencePlan }
  }
}

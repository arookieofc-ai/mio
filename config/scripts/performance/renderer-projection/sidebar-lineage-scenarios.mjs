import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createStore } from 'zustand/vanilla'

function prepareLineage(state, action) {
  const rows = Object.values(state.worktreesByRepo).flat()
  for (const [index, row] of rows.entries()) {
    row.instanceId = `instance-${index}`
    row.isArchived = false
  }
  state.worktreeLineageById = {}
  state.workspaceLineageByChildKey = {}
  state.crossStoreLineageByStoreKey = {}
  state.ownLineageInstallationId = 'device-a'
  state.removedRuntimeEnvironmentIds = new Set()
  if (action === 'sidebar-flat') {
    return []
  }
  if (action === 'sidebar-twins') {
    const child = rows[1]
    state.worktreesByRepo[child.repoId].push(
      { ...child, hostId: 'runtime:peer', instanceId: 'peer-child' },
      { ...child, comment: 'latest' }
    )
  }
  if (action === 'sidebar-folder' || action === 'sidebar-probe') {
    state.folderWorkspaces = [
      {
        id: 'parent',
        projectGroupId: 'group',
        executionHostId: 'local',
        folderPath: '/parent',
        displayName: 'root',
        isArchived: false
      }
    ]
  }
  if (action === 'sidebar-probe') {
    const [parent, child] = rows
    parent.runtimeOwnerEnvironmentId = 'green'
    const childWorkspaceKey = `worktree:${child.id}`
    state.crossStoreLineageByStoreKey[''] = {
      [childWorkspaceKey]: {
        childWorkspaceKey,
        childInstanceId: child.instanceId,
        parent: {
          workspaceKey: `worktree:${parent.id}`,
          installationId: 'device-b',
          instanceId: parent.instanceId
        },
        origin: 'manual',
        createdAt: 100,
        capture: { source: 'cli', confidence: 'explicit' }
      }
    }
    return [child.id]
  }
  const stride = action === 'sidebar-dense' || action === 'sidebar-burst' ? 2 : 20
  const children = []
  for (let index = 1; index < rows.length; index += stride) {
    const child = rows[index]
    const parent = rows[index - 1]
    children.push(child.id)
    if (action === 'sidebar-folder') {
      state.workspaceLineageByChildKey[`worktree:${child.id}`] = {
        parentWorkspaceKey: 'folder:parent',
        childInstanceId: child.instanceId
      }
    } else {
      state.worktreeLineageById[child.id] = {
        worktreeId: child.id,
        worktreeInstanceId: child.instanceId,
        parentWorktreeId: parent.id,
        parentWorktreeInstanceId: parent.instanceId
      }
    }
  }
  return children
}

export function measureSidebarLineage(api, state, updates, action) {
  const expected = prepareLineage(state, action)
  const store = createStore(() => state)
  const bump = api.createBumpWorktreeActivity(store.setState, store.getState)
  const statuses = new Map([
    ['green', { status: { hostDescriptor: { installationId: 'device-b' } } }]
  ])
  const probe = action === 'sidebar-probe'
  const burst = action === 'sidebar-burst'
  const twins = action === 'sidebar-twins'
  const sort = action === 'sidebar-sort'
  const branch = action === 'sidebar-branch'
  const switchBranch = api.createUpdateWorktreeGitIdentity(store.setState, store.getState)
  const patches = sort
    ? updates.map(({ worktreeId, updates, executionHostId }) => ({
        repoId: api.getIndexedWorktreeById(state.worktreesByRepo, worktreeId).repoId,
        hostId: executionHostId,
        sortOrders: [{ worktreeId, sortOrder: updates.sortOrder }]
      }))
    : []
  let children = api.selectSidebarChildrenByParentIdentity(state, statuses)
  const original = children
  let changes = 0
  function observe(next, runtimeStatuses) {
    const result = api.selectSidebarChildrenByParentIdentity(next, runtimeStatuses)
    if (result !== children) {
      changes++
    }
    children = result
  }
  if (!probe && !burst) {
    store.subscribe((next) => observe(next, statuses))
  }
  api.calls.length = 0
  const start = performance.now()
  for (const [index, update] of updates.entries()) {
    if (probe) {
      observe(state, new Map(statuses))
    } else if (twins) {
      store.setState((current) => ({
        worktreesByRepo: api.applyWorktreeUpdates(
          current.worktreesByRepo,
          expected[0],
          { lastActivityAt: index + 1 },
          index % 2 ? 'runtime:peer' : 'local'
        )
      }))
    } else if (sort) {
      store.setState((current) => api.patchWorktreeSortOrderBatch(current, [patches[index]]))
    } else if (branch) {
      switchBranch(
        update.worktreeId,
        { branch: `refs/heads/switch-${index}` },
        update.executionHostId
      )
    } else {
      bump(burst ? expected[index % expected.length] : update.worktreeId)
    }
  }
  if (burst) {
    observe(store.getState(), statuses)
  }
  const elapsed = performance.now() - start
  const next = store.getState()
  const parents = api.selectSidebarLineageParentIdentities(next, statuses)
  assert.equal(api.calls.length, probe || sort || branch || twins ? 0 : updates.length)
  if (twins) {
    const copies = api.catalog.getIndexedWorktreesById(next.worktreesByRepo, expected[0])
    assert.equal(copies.length, 2)
    assert.equal(copies[0].comment, 'latest')
    assert.equal(copies[0].lastActivityAt, updates.length - 1)
    assert.equal(copies[1].lastActivityAt, updates.length)
    assert.equal(changes, updates.length / 2)
  }
  if (sort || branch) {
    assert.equal(sort ? next.sortOrderEpoch : next.sortEpoch, 1 + updates.length)
    for (const [index, update] of updates.entries()) {
      const row = api.getIndexedWorktreeById(next.worktreesByRepo, update.worktreeId)
      const old = api.getIndexedWorktreeById(state.worktreesByRepo, update.worktreeId)
      assert.notEqual(row, old)
      if (sort) {
        assert.equal(row.sortOrder, update.updates.sortOrder)
        assert.notEqual(old.sortOrder, row.sortOrder)
      } else {
        assert.equal(row.branch, `refs/heads/switch-${index}`)
        assert.equal(row.displayName, `switch-${index}`)
        assert.notEqual(old.branch, row.branch)
      }
    }
  }
  assert.equal(children, api.selectSidebarChildrenByParentIdentity(next, statuses))
  assert.deepEqual(
    [...children.values()].flat().map((row) => row.id),
    expected
  )
  for (const row of [...original.values()].flat()) {
    assert.equal(row.lastActivityAt, 0)
  }
  for (const row of [...children.values()].flat()) {
    assert.equal(row, api.getIndexedWorktreeById(next.worktreesByRepo, row.id))
  }
  if (probe) {
    assert.equal(children, original)
    assert.equal(
      api.selectSidebarChildrenByParentIdentity(
        { ...state, removedRuntimeEnvironmentIds: new Set(['green']) },
        statuses
      ).size,
      0
    )
  }
  return { elapsed, next, calls: [...api.calls], projection: { children, parents, changes } }
}

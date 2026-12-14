import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { compileFunction } from 'node:vm'
import { performance } from 'node:perf_hooks'
import { setImmediate } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { createStore } from 'zustand/vanilla'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import {
  baselineTypeScriptSource,
  listBenchmarkModulePaths,
  resolveBenchmarkCommit
} from '../measurement/pinned-benchmark-source.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const require = createRequire(import.meta.url)
const selectionModule =
  'src/renderer/src/components/tab-group/workspace-model/close-tab-selection.ts'
const entry = `
  export { withEditorBufferRecords, assertEditorBufferInvariant } from '@/store/slices/editor/buffers/editor-buffer-record-lifecycle'
  export { needsSavePromptOnClose } from '@/store/slices/editor/buffers/editor-buffer-close-rule'
  export { createTabsBulkCloseActions } from '@/store/slices/tabs/tabs-bulk-close-actions'
  export { createTabsCloseActions } from '@/store/slices/tabs/tabs-close-actions'
  export { createRecentlyClosedEditorTabs } from '@/store/slices/editor/closing/recently-closed-editor-tabs'
  export { createCloseFileAction } from '@/store/slices/editor/closing/close-file-action'
`

const externalDesktopActions = {
  name: 'external-desktop-actions',
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, (args) =>
      args.kind === 'dynamic-import' ? { path: args.path, external: true } : undefined
    )
  }
}

async function load(commit) {
  const selection =
    !commit || listBenchmarkModulePaths(root, commit, [selectionModule]).has(selectionModule)
      ? `export {closeTabSelection} from './${selectionModule}'`
      : ''
  const result = await build({
    stdin: { contents: entry + selection, resolveDir: root, loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    alias: { '@': resolve(root, 'src/renderer/src') },
    define: {
      'import.meta.env': '{"DEV":false,"PROD":true,"VITE_EXPOSE_STORE":"false"}',
      MIO_LAYOUT_OWNER: '"window"'
    },
    loader: { '.png': 'empty', '.css': 'empty', '.svg': 'empty', '.webp': 'empty' },
    plugins: [externalDesktopActions, ...(commit ? [baselineTypeScriptSource(root, commit)] : [])],
    logLevel: 'error'
  })
  const module = { exports: {} }
  const run = compileFunction(result.outputFiles[0].text, ['module', 'exports', 'require'])
  run(module, module.exports, require)
  return module.exports
}

function workspaceFixture(api, size, workspaceCount, action) {
  const activeWorktreeId = 'repo::/repo/active'
  const groupId = 'editor-group'
  const worktreeIds = [activeWorktreeId]
  for (let index = 1; index < workspaceCount; index++) {
    worktreeIds.push(`repo::/repo/background-${index}`)
  }

  const tabsByWorktree = Object.fromEntries(worktreeIds.map((id) => [id, []]))
  const groupsByWorktree = Object.fromEntries(worktreeIds.map((id) => [id, []]))
  const editorFiles = []
  for (let workspace = 0; workspace < worktreeIds.length; workspace++) {
    const worktreeId = worktreeIds[workspace]
    const count = workspace === 0 ? size : 1
    const tabs = tabsByWorktree[worktreeId]
    const group = workspace === 0 ? groupId : `background-group-${workspace}`
    for (let index = 0; index < count; index++) {
      const id = `file-${workspace}-${index}`
      const file = {
        id,
        filePath: `/repo/${workspace === 0 ? 'active' : `background-${workspace}`}/${id}.ts`,
        relativePath: `${id}.ts`,
        worktreeId,
        language: 'typescript',
        isDirty:
          action === 'group close except dirty' &&
          workspace === 0 &&
          index === Math.floor(size / 2),
        mode: 'edit',
        isPreview: false,
        isUntitled: false,
        readOnly: false,
        lastKnownDiskSignature: `disk-${id}`
      }
      const tab = {
        id: `tab-${workspace}-${index}`,
        entityId: id,
        worktreeId,
        groupId: group,
        contentType: 'editor',
        label: `${id}.ts`,
        isPinned: action !== 'group close all' && workspace === 0 && index === 0
      }
      editorFiles.push(file)
      tabs.push(tab)
    }
    const order = tabs.map((tab) => tab.id)
    const activeTabId = order[Math.floor(count / 3)]
    groupsByWorktree[worktreeId].push({
      id: group,
      worktreeId,
      activeTabId,
      tabOrder: order,
      recentTabIds: [...order.slice(-10).filter((id) => id !== activeTabId), activeTabId]
    })
  }

  const activeTabs = tabsByWorktree[activeWorktreeId]
  const activeGroup = groupsByWorktree[activeWorktreeId][0]
  const activeFile = editorFiles[Math.floor(size / 3)]
  const interactions = []
  const initial = {
    activeWorktreeId,
    activeTabId: null,
    activeFileId: activeFile.id,
    activeBrowserTabId: null,
    activeTabType: 'editor',
    activeFileIdByWorktree: { [activeWorktreeId]: activeFile.id },
    activeTabIdByWorktree: { [activeWorktreeId]: null },
    activeTabTypeByWorktree: { [activeWorktreeId]: 'editor' },
    activeBrowserTabIdByWorktree: {},
    activeGroupIdByWorktree: { [activeWorktreeId]: groupId },
    splitLandingGroupIds: {},
    layoutByWorktree: Object.fromEntries(
      worktreeIds.map((id, index) => [
        id,
        { type: 'leaf', groupId: index ? `background-group-${index}` : groupId }
      ])
    ),
    unifiedTabsByWorktree: tabsByWorktree,
    groupsByWorktree,
    tabBarOrderByWorktree: Object.fromEntries(
      worktreeIds.map((id) => [id, tabsByWorktree[id].map((tab) => tab.entityId)])
    ),
    tabsByWorktree: Object.fromEntries(worktreeIds.map((id) => [id, []])),
    browserTabsByWorktree: Object.fromEntries(worktreeIds.map((id) => [id, []])),
    repos: [{ id: 'repo', path: '/repo', connectionId: null }],
    worktreesByRepo: { repo: worktreeIds.map((id) => ({ id, repoId: 'repo', path: id })) },
    folderWorkspaces: [],
    openFiles: [],
    editorBuffers: {},
    editorBufferIdOf: {},
    editorBufferViews: {},
    editorBufferDetached: {},
    editorBufferKept: {},
    editorBufferIdentityRevision: 0,
    editorDrafts: {},
    editorCursorLine: {},
    markdownViewMode: {},
    markdownRichModeSizeOverride: {},
    editorViewMode: {},
    markdownFrontmatterVisible: {},
    markdownTableOfContentsVisible: {},
    pendingEditorReveal: null,
    pendingEditorFocusRequest: null,
    recentlyClosedTabKindsByWorktree: {},
    recentlyClosedEditorTabsByWorktree: {},
    settings: {},
    unreadTerminalTabs: {},
    unreadTerminalPanes: {},
    unreadAgentCompletionPanes: {},
    terminalLayoutsByTabId: {},
    recordFeatureInteraction: (feature, count = 1) => {
      for (let index = 0; index < count; index++) {
        interactions.push(feature)
      }
    }
  }

  const store = createStore(
    api.withEditorBufferRecords(
      (set, get) => ({
        ...initial,
        ...api.createTabsCloseActions(set, get),
        ...api.createTabsBulkCloseActions(set, get),
        ...api.createRecentlyClosedEditorTabs(set, get),
        ...api.createCloseFileAction(set, get)
      }),
      false
    )
  )
  store.setState({ openFiles: editorFiles })
  let writes = 0
  store.subscribe(() => writes++)
  return {
    store,
    activeWorktreeId,
    activeTabs,
    activeGroup,
    editorFiles,
    interactions,
    writes: () => writes
  }
}

function snapshot(api, fixture) {
  const state = fixture.store.getState()
  api.assertEditorBufferInvariant(state)
  return {
    state: Object.fromEntries(
      Object.entries(state).filter(([, value]) => typeof value !== 'function')
    ),
    interactions: [...fixture.interactions]
  }
}

function closeOperation(api, fixture, action) {
  const { store, activeTabs, activeGroup, activeWorktreeId } = fixture
  const state = store.getState()
  if (action === 'closeAllFiles') {
    return () => state.closeAllFiles()
  }
  const keepTab = activeTabs[Math.max(1, Math.floor(activeTabs.length / 2))]
  if (action === 'closeOtherTabs') {
    return () => state.closeOtherTabs(keepTab.id)
  }
  if (action.startsWith('group close')) {
    const selected = activeTabs.filter(
      (tab) => !tab.isPinned && (action !== 'group close others' || tab !== keepTab)
    )
    const ids = selected.map((tab) => tab.id)
    const files = new Map(selected.map((tab) => [tab.id, tab.entityId]))
    const closeOne = (id) => {
      if (!api.needsSavePromptOnClose(store.getState(), files.get(id))) {
        state.closeUnifiedTab(id)
      }
    }
    return () => {
      if (api.closeTabSelection) {
        api.closeTabSelection(state, activeWorktreeId, ids, closeOne)
      } else {
        for (const id of ids) {
          closeOne(id)
        }
      }
    }
  }
  const activeId = activeGroup.activeTabId
  const mruId = activeGroup.recentTabIds.at(-2)
  assert(activeId && mruId, 'Partial close fixture needs an active tab and an MRU tab')
  const ids = activeTabs
    .filter(
      (tab, index) => index > 0 && (index % 4 === 0 || tab.id === activeId || tab.id === mruId)
    )
    .map((tab) => tab.id)
  assert(
    ids.includes(activeId) && ids.includes(mruId),
    'Partial close must include active and MRU tabs'
  )
  return () => state.closeUnifiedTabs(ids)
}

function verifyScenario(output, fixture, action) {
  const activeIds = new Set(fixture.activeTabs.map((tab) => tab.entityId))
  const beforeIds = fixture.editorFiles.map((file) => file.id)
  const retainedFileIds = output.state.openFiles.map((file) => file.id)
  if (action === 'closeAllFiles' || action === 'group close all') {
    assert.deepStrictEqual(
      retainedFileIds,
      beforeIds.filter((id) => !activeIds.has(id)),
      'Close all must retain files in non-active workspaces'
    )
    assert.equal(
      output.state.recentlyClosedEditorTabsByWorktree[fixture.activeWorktreeId]?.length,
      Math.min(10, activeIds.size)
    )
  } else {
    assert(retainedFileIds.length < beforeIds.length, `${action} should close editor files`)
  }
  const activeTab = fixture.activeTabs.find((tab) => tab.id === fixture.activeGroup.activeTabId)
  const mruTabId = fixture.activeGroup.recentTabIds.at(-2)
  const retainedTabs = new Set(
    output.state.unifiedTabsByWorktree[fixture.activeWorktreeId].map((tab) => tab.id)
  )
  assert.equal(output.interactions.length, activeIds.size - retainedTabs.size)
  if (
    action === 'closeOtherTabs' ||
    action === 'group close others' ||
    action === 'group close except dirty'
  ) {
    const anchor = fixture.activeTabs[Math.max(1, Math.floor(fixture.activeTabs.length / 2))]
    assert(retainedFileIds.includes(anchor.entityId), 'Anchor tab must remain open')
    assert(retainedFileIds.includes(fixture.activeTabs[0].entityId), 'Pinned tab must remain open')
    assert(!retainedTabs.has(activeTab.id), 'Close other tabs must close the active tab')
    if (action === 'group close except dirty') {
      assert.equal(retainedTabs.size, 2)
      assert(output.state.openFiles.find((file) => file.id === anchor.entityId)?.isDirty)
    }
  }
  if (action === 'partial close') {
    assert(!retainedTabs.has(activeTab.id), 'Partial close must close the active tab')
    assert(!retainedTabs.has(mruTabId), 'Partial close must close the MRU tab')
  }
}

async function main() {
  const baselineRef = process.argv[2] ?? 'HEAD'
  const pairCount = Number(process.argv[3] ?? 8)
  const scenarioFilter = process.argv[4]
  const commit = resolveBenchmarkCommit(root, baselineRef)
  const schedule = buildCounterbalancedSchedule(pairCount, 'baseline', 'working tree')
  const implementations = { baseline: await load(commit), 'working tree': await load() }
  const filter = scenarioFilter ? new RegExp(scenarioFilter) : null
  const results = []

  console.log(
    `${commit} vs working tree, ${process.version}, ${pairCount} pairs, median elapsed time`
  )
  for (const workspaceCount of [1, 3]) {
    for (const size of [10, 200, 1000]) {
      for (const action of [
        'closeAllFiles',
        'closeOtherTabs',
        'group close others',
        'group close all',
        'group close except dirty',
        'partial close'
      ]) {
        const label = `${action}, ${size} active files, ${workspaceCount} workspace${workspaceCount === 1 ? '' : 's'}`
        if (filter && !filter.test(label)) {
          continue
        }
        const samples = { baseline: [], 'working tree': [] }
        const writeCounts = { baseline: [], 'working tree': [] }
        async function run(arm, timed) {
          await setImmediate()
          const api = implementations[arm]
          const fixture = workspaceFixture(api, size, workspaceCount, action)
          const operation = closeOperation(api, fixture, action)
          api.assertEditorBufferInvariant(fixture.store.getState())
          const start = performance.now()
          operation()
          if (timed) {
            samples[arm].push(performance.now() - start)
            writeCounts[arm].push(fixture.writes())
          }
          const output = snapshot(api, fixture)
          verifyScenario(output, fixture, action)
          return output
        }

        const expected = await run('baseline', false)
        assert.deepStrictEqual(await run('working tree', false), expected, label)
        for (const arms of schedule) {
          for (const arm of arms) {
            assert.deepStrictEqual(await run(arm, true), expected, label)
          }
        }
        const baselineMs = medianBenchmarkSamples(samples.baseline)
        const workingTreeMs = medianBenchmarkSamples(samples['working tree'])
        results.push({
          label,
          baselineMs,
          workingTreeMs,
          baselineWrites: medianBenchmarkSamples(writeCounts.baseline),
          workingTreeWrites: medianBenchmarkSamples(writeCounts['working tree'])
        })
      }
    }
  }

  assert(results.length > 0, 'No scenario matched the filter')
  console.table(
    results.map((row) => ({
      scenario: row.label,
      baselineMs: row.baselineMs.toFixed(3),
      workingTreeMs: row.workingTreeMs.toFixed(3),
      speedup: `${(row.baselineMs / row.workingTreeMs).toFixed(2)}x`,
      baselineWrites: row.baselineWrites,
      workingTreeWrites: row.workingTreeWrites
    }))
  )
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main()
}

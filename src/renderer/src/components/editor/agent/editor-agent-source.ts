import type { EditorView, ViewUpdate } from '@codemirror/view'
import type { EditorSelection, Text } from '@codemirror/state'
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { createEditorLiveRanges } from './editor-live-ranges'
import { createEditorChangeHistory } from './editor-change-history'
import {
  authorityKey,
  type HostAuthorityKey
} from '../../../../../shared/execution-host/host-authority'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  relativePathInsideRoot,
  normalizeRuntimePathForComparison
} from '../../../../../shared/file-access/cross-platform-path'
import {
  resolveSourceCopy,
  resolveOwnerOnHost,
  NO_RESOURCE_EVIDENCE
} from '@/lib/workspace/ownership/workspace-copy-owner'
import {
  getRuntimeEnvironmentRegistration,
  onRuntimeEnvironmentRevisionsPublished,
  type RuntimeEnvironmentRegistration
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useAppStore } from '@/store'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { AppState } from '@/store/types'
import type { CodeIntelBundleContext } from '../codemirror/codemirror-code-intel-bundle'

export type EditorAgentSource = {
  view: EditorView
  ranges: ReturnType<typeof createEditorLiveRanges>
  history: ReturnType<typeof createEditorChangeHistory>
  viewId: string
  fileId: string
  filePath: string
  relativePath: string
  root: string
  worktreeId: string
  hostId: ExecutionHostId
  owner: HostAuthorityKey
  environmentId: string | null
  registration?: RuntimeEnvironmentRegistration
  getContext: () => CodeIntelBundleContext
}

export type InlineSelection = {
  source: EditorAgentSource
  doc: Text
  selection: EditorSelection
  revision: string
}

type RegisteredEditors = {
  views: ReadonlyMap<string, EditorAgentSource>
  focused?: EditorAgentSource
  inline?: InlineSelection
}

// Mounted views own their references and recent changes.
export const useEditorAgentViews = create<RegisteredEditors>(() => ({ views: new Map() }))

export function updateAgentEditor(viewId: string, update: ViewUpdate) {
  if (update.docChanged || update.selectionSet) {
    const { inline, views } = useEditorAgentViews.getState()
    const source = views.get(viewId)
    if (source?.view === update.view) {
      source.ranges.update(update.changes)
    }
    if (
      inline?.source.view === update.view &&
      (update.docChanged || !update.state.selection.eq(inline.selection))
    ) {
      useEditorAgentViews.setState({ inline: undefined })
    }
  }
}

export function registerAgentEditor(view: EditorView, getContext: () => CodeIntelBundleContext) {
  const initial = getContext()
  if (
    !initial.worktreeId ||
    !initial.workspaceRoot ||
    !relativePathInsideRoot(initial.workspaceRoot, initial.filePath)
  ) {
    return
  }
  let release = bindEditor(view, getContext)
  if (release) {
    return release
  }
  // A restored file can mount before its workspace catalog and pairing arrive.
  const retry = () => {
    release = bindEditor(view, getContext)
    if (release) {
      stopWaiting()
    }
  }
  const unsubscribe = useAppStore.subscribe((state, previous) => {
    if (
      state.openFiles !== previous.openFiles ||
      state.repos !== previous.repos ||
      selectWorktreesByRepo(state) !== selectWorktreesByRepo(previous) ||
      selectFolderWorkspaces(state) !== selectFolderWorkspaces(previous) ||
      selectDetectedWorktreesByRepo(state) !== selectDetectedWorktreesByRepo(previous) ||
      state.projectGroups !== previous.projectGroups ||
      state.runtimeEnvironmentCatalogHydrated !== previous.runtimeEnvironmentCatalogHydrated ||
      state.runtimeEnvironments !== previous.runtimeEnvironments
    ) {
      retry()
    }
  })
  const unsubscribeRevisions = onRuntimeEnvironmentRevisionsPublished(retry)
  function stopWaiting() {
    unsubscribe()
    unsubscribeRevisions()
  }
  return () => {
    stopWaiting()
    release?.()
  }
}

function bindEditor(view: EditorView, getContext: () => CodeIntelBundleContext) {
  const { worktreeId, filePath, fileId, workspaceRoot: root, viewId } = getContext()
  const state = useAppStore.getState()
  const file = state.openFiles.find((item) => item.id === fileId)
  if (
    !worktreeId ||
    !root ||
    !file ||
    file.mode !== 'edit' ||
    file.isUntitled ||
    file.filePath !== filePath ||
    file.liveTail ||
    file.externalSshTargetId ||
    file.worktreeId !== worktreeId
  ) {
    return
  }
  const relativePath = relativePathInsideRoot(root, filePath)
  const copy = resolveSourceCopy(state, worktreeId, file)
  if (!relativePath || copy.kind !== 'resolved') {
    return
  }
  const { endpoint, at } = copy.owner
  const environmentId = endpoint.kind === 'environment' ? endpoint.environmentId : null
  const hostId = environmentId && at === 'local' ? toRuntimeExecutionHostId(environmentId) : at
  const registration = environmentId ? getRuntimeEnvironmentRegistration(environmentId) : undefined
  if (environmentId && !registration) {
    return
  }
  const source: EditorAgentSource = {
    view,
    ranges: createEditorLiveRanges(),
    history: createEditorChangeHistory(),
    viewId,
    filePath,
    relativePath,
    root,
    fileId,
    worktreeId,
    hostId,
    environmentId,
    getContext,
    owner: authorityKey(copy.owner),
    registration
  }
  useEditorAgentViews.setState(({ views }) => ({ views: new Map(views).set(viewId, source) }))
  const focus = () => useEditorAgentViews.setState({ focused: source })
  view.contentDOM.addEventListener('focus', focus)
  if (view.hasFocus) {
    focus()
  }
  return () => {
    view.contentDOM.removeEventListener('focus', focus)
    useEditorAgentViews.setState((current) => {
      const views = new Map(current.views)
      if (views.get(viewId) === source) {
        views.delete(viewId)
      }
      return {
        views,
        focused: current.focused === source ? undefined : current.focused,
        inline: current.inline?.source === source ? undefined : current.inline
      }
    })
  }
}

export function currentSourceFile(
  source: EditorAgentSource,
  state: AppState = useAppStore.getState()
) {
  const { worktreeId, environmentId, fileId, filePath, view, viewId, root } = source
  if (
    !view.dom.isConnected ||
    state.activeWorktreeId !== worktreeId ||
    useEditorAgentViews.getState().views.get(viewId) !== source ||
    (environmentId && getRuntimeEnvironmentRegistration(environmentId) !== source.registration)
  ) {
    return
  }
  const file = state.openFiles.find((item) => item.id === fileId)
  if (
    !file ||
    file.filePath !== filePath ||
    file.worktreeId !== worktreeId ||
    file.mode !== 'edit' ||
    file.isUntitled ||
    file.liveTail ||
    file.externalSshTargetId ||
    source.getContext().filePath !== filePath ||
    source.getContext().worktreeId !== worktreeId ||
    source.getContext().workspaceRoot !== root
  ) {
    return
  }
  const resource = resolveSourceCopy(state, worktreeId, file)
  const active = resolveSourceCopy(state, worktreeId, 'selection')
  if (
    resource.kind !== 'resolved' ||
    active.kind !== 'resolved' ||
    authorityKey(resource.owner) !== source.owner ||
    authorityKey(active.owner) !== source.owner
  ) {
    return
  }
  const known = state.getKnownWorktreeById(worktreeId, source.hostId)
  if (
    !known ||
    normalizeRuntimePathForComparison(known.path) !== normalizeRuntimePathForComparison(root)
  ) {
    return
  }
  return file
}

export function useCurrentSourceFile(source: EditorAgentSource | undefined) {
  const registration = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    source?.environmentId ? getRuntimeEnvironmentRegistration(source.environmentId) : undefined
  )
  return useAppStore((state) =>
    source && registration === source.registration ? currentSourceFile(source, state) : undefined
  )
}

export function sameEditorHost(
  source: EditorAgentSource,
  hostId: ExecutionHostId | undefined,
  state = useAppStore.getState()
) {
  const match = hostId
    ? resolveOwnerOnHost(state, source.worktreeId, hostId)
    : resolveSourceCopy(state, source.worktreeId, NO_RESOURCE_EVIDENCE)
  return match.kind === 'resolved' && authorityKey(match.owner) === source.owner
}

export function visibleEditor(source: EditorAgentSource) {
  const element = source.view.dom
  return (
    element.getClientRects().length > 0 &&
    element.checkVisibility?.({ visibilityProperty: true }) !== false
  )
}

export function findAgentEditor(
  registered: RegisteredEditors,
  worktreeId: string,
  hostId: string,
  fileId?: string | null
) {
  const matches = (source: EditorAgentSource) =>
    source.worktreeId === worktreeId &&
    source.hostId === hostId &&
    (!fileId || source.fileId === fileId)
  if (registered.focused && matches(registered.focused)) {
    return registered.focused
  }
  return [...registered.views.values()].findLast(matches)
}

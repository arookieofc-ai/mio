import type { Dispatch, SetStateAction } from 'react'
import { useMemo, useRef } from 'react'
import { useAppStore } from '@/store/index'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { useWorkspaceFileBrowserActionPredicate } from '@/lib/browser/documents/file-preview'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GitStatusEntry } from '../../../../../../shared/git/status/git-status-types'
import type { FileExplorerRowProjection } from './file-explorer-row-projection'
import type { TreeNode } from './file-explorer-types'
import {
  buildFolderStatusMap,
  buildStatusMap
} from '../../../../../../shared/git/status/git-path-decoration'
import { useFileDeletion } from '../mutations/useFileDeletion'
import { useFileExplorerDragDrop } from '../mutations/useFileExplorerDragDrop'
import { useFileExplorerHandlers } from '../mutations/useFileExplorerHandlers'
import { useFileExplorerImport } from '../mutations/useFileExplorerImport'
import { useExplorerTransfer } from '../mutations/use-file-explorer-clipboard-paste'
import { useFileExplorerInlineInput } from '../mutations/useFileExplorerInlineInput'
import type { InlineInput } from '../mutations/file-explorer-inline-input-row'
import { useFileExplorerNodeCommands } from '../mutations/use-file-explorer-node-commands'
import { useFileExplorerRowScrolling } from '../selection/use-file-explorer-row-scrolling'
import { useFileExplorerLoadMore } from './use-file-explorer-load-more'
import { useFileExplorerTreeLoadEffects } from './use-file-explorer-tree-load-effects'
import { useFileExplorerWatch } from '../watching/useFileExplorerWatch'
import { useClearNameFilterForReveal } from '../navigation/use-clear-name-filter-for-reveal'
import type { useFileExplorerSelection } from '../selection/useFileExplorerSelection'
import type { useFileExplorerTree } from './useFileExplorerTree'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import type { LocalPathOpenOwner } from '@/lib/files/os-open/local-path-open-guard'

// Why: a stable reference keeps the selector from re-rendering the pane when the active worktree has no status.
const NO_GIT_STATUS_ENTRIES: GitStatusEntry[] = []

export type FileExplorerTreeContext = {
  activeRepo: Repo | null
  worktreePath: string | null
  displayRootPath: string | null
  hasNameFilter: boolean
  tree: ReturnType<typeof useFileExplorerTree>
  selection: ReturnType<typeof useFileExplorerSelection>
  rowProjection: FileExplorerRowProjection
  rowExpandedPaths: Set<string>
  visibleRowCount: number
}

type UseFileExplorerTreePaneStateParams = FileExplorerTreeContext & {
  onRevealOutsideRoot?: () => void
  activeWorktreeId: string | null
  visibleFilesWorktreePath: string | null
  effectiveExpanded: Set<string>
  expanded: Set<string>
  openFiles: OpenFile[]
  inlineInput: InlineInput | null
  setInlineInput: Dispatch<SetStateAction<InlineInput | null>>
  hasNameFilterQuery: boolean
  setNameFilterQuery: Dispatch<SetStateAction<string>>
  handleToggleNameFilterDir: (worktreeId: string, dirPath: string) => void
  selectedNode: TreeNode | null
  pathOwner: LocalPathOpenOwner
}

/** Call above FileExplorer’s null-worktree return; losing reset/SSH refs for one render would discard the returning workspace’s directory cache. */
export function useFileExplorerTreePaneState({
  onRevealOutsideRoot,
  activeWorktreeId,
  activeRepo,
  worktreePath,
  visibleFilesWorktreePath,
  displayRootPath,
  effectiveExpanded,
  expanded,
  openFiles,
  inlineInput,
  setInlineInput,
  hasNameFilter,
  hasNameFilterQuery,
  setNameFilterQuery,
  handleToggleNameFilterDir,
  tree,
  selection,
  selectedNode,
  rowProjection,
  rowExpandedPaths,
  visibleRowCount,
  pathOwner
}: UseFileExplorerTreePaneStateParams) {
  const {
    dirCache,
    setDirCache,
    loadingDirPaths,
    rootCache,
    rootError,
    loadDir,
    statPath,
    markPathAsDirectory,
    refreshTree,
    refreshDir,
    loadMoreDir,
    isDirStale,
    resetAndLoad
  } = tree
  const {
    setSingleSelectedPath,
    setSelectedPaths,
    resetSelection,
    selectRowWithModifiers,
    moveSelection,
    selectedPaths
  } = selection

  useClearNameFilterForReveal({
    activeWorktreeId,
    visibleFilesWorktreePath,
    hasNameFilter,
    setNameFilterQuery
  })

  const scrollRef = useRef<HTMLDivElement>(null)
  const canOpenWorkspaceFileBrowserForPath =
    useWorkspaceFileBrowserActionPredicate(activeWorktreeId)
  const ownerRuntimeEnvironmentId = useAppStore((s) =>
    runtimeEnvironmentIdOrLocalUnlessTwin(s, activeWorktreeId)
  )
  const toggleDir = useAppStore((s) => s.toggleDir)
  const openFile = useAppStore((s) => s.openFile)
  const makePreviewFilePermanent = useAppStore((s) => s.makePreviewFilePermanent)
  const entries = useAppStore((s) =>
    activeWorktreeId
      ? (s.gitStatusByWorktree[activeWorktreeId] ?? NO_GIT_STATUS_ENTRIES)
      : NO_GIT_STATUS_ENTRIES
  )
  const closeFile = useAppStore((s) => s.closeFile)

  const runtimeDownloadContext = useMemo(
    () =>
      ownerRuntimeEnvironmentId && activeWorktreeId && worktreePath
        ? {
            target: runtimeTargetForOwnerEnvironment(ownerRuntimeEnvironmentId),
            worktreeId: activeWorktreeId,
            worktreePath,
            connectionId: activeRepo?.connectionId ?? undefined
          }
        : null,
    [activeRepo?.connectionId, ownerRuntimeEnvironmentId, activeWorktreeId, worktreePath]
  )
  const isWindows = useMemo(() => navigator.userAgent.includes('Windows'), [])

  const statusByRelativePath = useMemo(() => buildStatusMap(entries), [entries])
  const folderStatusByRelativePath = useMemo(() => buildFolderStatusMap(entries), [entries])

  const deletion = useFileDeletion({
    activeWorktreeId,
    worktreePath,
    openFiles,
    closeFile,
    refreshDir,
    setSelectedPaths,
    isWindows
  })

  const dragDrop = useFileExplorerDragDrop({
    worktreePath,
    displayRootPath,
    activeWorktreeId,
    expanded,
    toggleDir,
    refreshDir,
    scrollRef,
    getOperationOwnerForPath: (path) => rowProjection.getRowByPath(path)?.operationOwner
  })

  useFileExplorerTreeLoadEffects({
    workspaceKey: activeWorktreeId,
    visibleFilesWorktreePath,
    displayRootPath,
    expanded: effectiveExpanded,
    dirCache,
    loadingDirPaths,
    rootError:
      rootError ?? (displayRootPath ? tree.dirCache[displayRootPath]?.error : null) ?? null,
    isDirStale,
    loadDir,
    refreshTree,
    resetAndLoad,
    resetSelection,
    setNameFilterQuery
  })

  const inlineInputState = useFileExplorerInlineInput({
    activeWorktreeId,
    inlineInput,
    setInlineInput,
    displayRootPath,
    worktreePath: visibleFilesWorktreePath,
    expanded,
    rowProjection,
    scrollRef,
    refreshDir
  })

  useFileExplorerWatch({
    worktreePath: visibleFilesWorktreePath,
    activeWorktreeId,
    dirCache,
    setDirCache,
    expanded: effectiveExpanded,
    setSelectedPath: setSingleSelectedPath,
    refreshDir,
    refreshTree,
    inlineInput: inlineInputState.inlineInput,
    dragSourcePath: dragDrop.dragSourcePath,
    isNativeDragOver: dragDrop.isNativeDragOver,
    operationOwner: rootCache?.operationOwner
  })

  const fileDropOwnerRef = useFileExplorerImport({
    displayRootPath,
    worktreePath: visibleFilesWorktreePath,
    worktreeId: activeWorktreeId,
    refreshDir,
    clearNativeDragState: dragDrop.clearNativeDragState,
    setSelectedPath: setSingleSelectedPath,
    operationOwner: rootCache?.operationOwner
  })
  const { transfer, pasteFiles, clipboard } = useExplorerTransfer({
    workspaceId: tree.sourceWorkspaceId,
    worktreeId:
      tree.sourceWorkspaceId === activeWorktreeId && !inlineInput ? activeWorktreeId : null,
    worktreePath: visibleFilesWorktreePath,
    displayRootPath,
    rowProjection,
    dirCache,
    selectedPaths,
    owner: rootCache?.operationOwner,
    refreshDir
  })

  const rowScrolling = useFileExplorerRowScrolling({
    onRevealOutsideRoot,
    displayRootPath,
    visibleRowCount,
    inlineInputIndex: inlineInputState.inlineInputIndex,
    rowProjection,
    scrollRef,
    activeWorktreeId,
    worktreePath: visibleFilesWorktreePath,
    expanded,
    dirCache,
    loadingDirPaths,
    rootCache,
    loadDir,
    loadMoreDir,
    selectedPath: selection.selectedPath,
    setSelectedPath: setSingleSelectedPath,
    hasNameFilterQuery
  })

  useFileExplorerLoadMore({
    virtualizer: rowScrolling.virtualizer,
    rowProjection,
    dirCache,
    loadingDirPaths,
    loadMoreDir
  })

  const handlers = useFileExplorerHandlers({
    activeWorktreeId,
    runtimeEnvironmentId: ownerRuntimeEnvironmentId,
    openFile,
    makePreviewFilePermanent,
    toggleDir: hasNameFilter ? handleToggleNameFilterDir : toggleDir,
    loadDir,
    statPath,
    markPathAsDirectory,
    setSelectedPath: setSingleSelectedPath,
    scrollRef
  })

  const nodeCommands = useFileExplorerNodeCommands({
    activeWorktreeId,
    worktreePath,
    activeRepo,
    containerRef: rowScrolling.explorerShellRef,
    rowProjection,
    rowExpandedPaths,
    selectedPaths,
    selectedNode,
    selectRowWithModifiers,
    moveSelection,
    inlineInput: inlineInputState.inlineInput,
    startRename: inlineInputState.startRename,
    requestDelete: deletion.requestDelete,
    requestDeleteAll: deletion.requestDeleteAll,
    refreshDir,
    handleClick: handlers.handleClick,
    toggleDir: hasNameFilter ? handleToggleNameFilterDir : toggleDir,
    scrollToIndex: rowScrolling.scrollToIndex,
    pathOwner,
    clipboard
  })

  return {
    scrollRef,
    runtimeDownloadContext,
    canOpenWorkspaceFileBrowserForPath,
    statusByRelativePath,
    folderStatusByRelativePath,
    deletion,
    dragDrop,
    inlineInputState,
    rowScrolling,
    handlers,
    nodeCommands,
    fileDropOwnerRef,
    transfer,
    pasteFiles
  }
}

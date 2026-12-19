import React, { useCallback, useMemo, useState } from 'react'
import { useAppStore } from '@/store/index'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { getWorkspaceFileRevealOwner } from '@/lib/files/os-open/reveal-in-file-manager'
import { getRouteForLocalPathOpenOwner } from '@/lib/files/os-open/local-path-open-guard'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import {
  getExplorerDisplayRootOptions,
  getExplorerDisplayRootPath,
  getExplorerDisplayDepth,
  getExplorerEffectiveExpanded
} from '../navigation/file-explorer-display-root'
import { FileExplorerScopeNotice } from './FileExplorerScopeNotice'
import { useFileExplorerRootNavigation } from '../navigation/use-file-explorer-root-navigation'
import { useFileExplorerScopeTransition } from '../navigation/use-file-explorer-scope-transition'
import { useExplorerEditorFilePath } from '../navigation/use-explorer-editor-file-path'
import { basename } from '@/lib/path'
import { cn } from '@/lib/class-names'
import { isGitRepoKind } from '../../../../../../shared/repository/repo-kind'
import { getVisibleFileExplorerWorktreePath } from '../navigation/file-explorer-reset'
import { FileExplorerBackgroundMenu } from './FileExplorerBackgroundMenu'
import { FileExplorerFilesTreePane } from '../tree/FileExplorerFilesTreePane'
import { getSelectedFolderExpansion } from '../tree/file-explorer-subfolder-expansion'
import { useFileExplorerProjectView } from './FileExplorerProjectMenu'
import { handleFileExplorerNameFilterKey } from './file-explorer-name-filter-keyboard'
import { FileExplorerOpenFiles } from './FileExplorerOpenFiles'
import { FileExplorerLibraries } from '../libraries/FileExplorerLibraries'
import { FileExplorerSearch } from './FileExplorerQueryStrip'
import { FileExplorerToolbar, FileExplorerEmpty } from './FileExplorerToolbar'
import { SearchResultsPane } from '../content-search/SearchResultsPane'
import { useFileSearchPanel } from '../content-search/useFileSearchPanel'
import {
  getNameFilterCollapsedPathsAfterExpand,
  getNextNameFilterCollapsedPaths
} from '../tree/file-explorer-name-filter-projection'
import { useFileExplorerManualRefresh } from './useFileExplorerManualRefresh'
import { useFileExplorerTree } from '../tree/useFileExplorerTree'
import { getFileExplorerOperationOwnerFromState } from '../navigation/file-explorer-operation-owner'
import { useFileExplorerSelection } from '../selection/useFileExplorerSelection'
import { useFileExplorerVisibleRowProjection } from '../tree/useFileExplorerVisibleRowProjection'
import { useFileExplorerBackgroundMenu } from './use-file-explorer-background-menu'
import { useFileExplorerNameFilter } from './use-file-explorer-name-filter'
import { useFileExplorerTreePaneState } from '../tree/use-file-explorer-tree-pane-state'
import { useWslHostUnavailableReason } from '../../../../runtime/hosts/wsl/wsl-host-availability'
import { useWslHostReadOutage } from '../../../wsl-host-stopped/use-stopped-wsl-host'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { InlineInput } from '../mutations/file-explorer-inline-input-row'

type FileExplorerProps = { closeButton?: React.ReactNode }

const FileExplorerFilesMemo = React.memo(function FileExplorerFiles({
  closeButton
}: FileExplorerProps): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const explorerView = useAppStore((s) => s.rightSidebarExplorerView)
  const searchPanel = useFileSearchPanel(explorerView)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const runtimeEnvironmentId = useAppStore((s) =>
    runtimeEnvironmentIdOrLocalUnlessTwin(s, activeWorktreeId)
  )
  const wslHostUnavailable = useWslHostUnavailableReason(activeWorktreeId)
  const stoppedWslHost = useWslHostReadOutage(activeWorktreeId)
  const activeWorktree = useActiveWorktree()
  const activeRepo = useRepoById(activeWorktree?.repoId ?? null)
  // Why: a folder workspace has no repo row, so only the catalog owner names its SSH host.
  const openInOwner = useAppStore((s) =>
    getWorkspaceFileRevealOwner(s, activeWorktreeId, {
      connectionId: activeRepo?.connectionId,
      runtimeEnvironmentId
    })
  )
  const activeExpandedDirs = useAppStore((s) =>
    activeWorktreeId ? s.expandedDirs[activeWorktreeId] : undefined
  )
  const collapseAllDirs = useAppStore((s) => s.collapseAllDirs)
  const openFiles = useAppStore((s) => s.openFiles)
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const showDotfiles = useAppStore((s) =>
    activeWorktreeId ? (s.showDotfilesByWorktree[activeWorktreeId] ?? true) : true
  )
  const toggleShowDotfilesForWorktree = useAppStore((s) => s.toggleShowDotfilesForWorktree)

  const savedRoot = useAppStore((s) =>
    activeWorktreeId ? s.explorerDisplayRootByWorktree[activeWorktreeId] : undefined
  )
  const sparseOptions = useMemo(
    () => getExplorerDisplayRootOptions(activeWorktree),
    [activeWorktree]
  )
  const worktreePath = activeWorktree?.path ?? null
  const rootNavigation = useFileExplorerRootNavigation(
    activeWorktreeId,
    worktreePath,
    sparseOptions,
    savedRoot
  )
  const { choice: rootChoice, options: rootOptions } = rootNavigation
  const activeEditorFilePath = useExplorerEditorFilePath(activeWorktreeId, worktreePath)
  const displayRootPath = getExplorerDisplayRootPath(worktreePath, rootChoice)
  const displayDepth = getExplorerDisplayDepth(worktreePath, displayRootPath)
  const isFilesViewActive = explorerView === 'files'
  const visibleFilesWorktreePath = getVisibleFileExplorerWorktreePath({
    explorerView,
    rightSidebarOpen,
    worktreePath
  })
  const repoName = activeRepo?.displayName ?? (worktreePath ? basename(worktreePath) : '')
  const activeRepoSupportsGit = activeRepo ? isGitRepoKind(activeRepo) : false

  const expanded = useMemo(() => activeExpandedDirs ?? new Set<string>(), [activeExpandedDirs])

  const effectiveExpanded = useMemo(
    () =>
      getExplorerEffectiveExpanded(
        expanded,
        visibleFilesWorktreePath && displayRootPath !== worktreePath ? displayRootPath : null
      ),
    [expanded, visibleFilesWorktreePath, displayRootPath, worktreePath]
  )
  const tree = useFileExplorerTree(worktreePath, effectiveExpanded, activeWorktreeId)
  const [inlineInput, setInlineInput] = useState<InlineInput | null>(null)
  const {
    nameFilterQuery,
    setNameFilterQuery,
    nameFilterCollapsedPaths,
    setNameFilterCollapsedPaths,
    hasNameFilter,
    hasNameFilterQuery,
    nameFilterFiles,
    nameFilterSource,
    handleClearNameFilter
  } = useFileExplorerNameFilter({ isFilesViewActive, activeWorktreeId })

  const {
    rowProjection,
    ignoredByRelativePath,
    showGitIgnoredFiles,
    nameFilterExpandedPaths,
    toggleGitIgnoredFiles
  } = useFileExplorerVisibleRowProjection(
    activeWorktreeId,
    visibleFilesWorktreePath,
    tree.dirCache,
    expanded,
    activeRepoSupportsGit && isFilesViewActive,
    showDotfiles,
    nameFilterSource,
    hasNameFilter ? nameFilterCollapsedPaths : null,
    visibleFilesWorktreePath ? displayRootPath : null,
    inlineInput?.existingPath ?? inlineInput?.parentPath
  )
  const rowExpandedPaths = useMemo(
    () =>
      hasNameFilter
        ? nameFilterExpandedPaths
        : nameFilterExpandedPaths.size > 0
          ? new Set([...expanded, ...nameFilterExpandedPaths])
          : expanded,
    [expanded, hasNameFilter, nameFilterExpandedPaths]
  )
  const visibleRowCount = rowProjection.getVisibleCount()
  const manualRefresh = useFileExplorerManualRefresh(tree.refreshTree)
  const canCollapseAll = isFilesViewActive && !hasNameFilter && expanded.size > 0
  const handleCollapseAll = useCallback(() => {
    if (!activeWorktreeId || !isFilesViewActive || hasNameFilter) {
      return
    }
    collapseAllDirs(activeWorktreeId)
  }, [activeWorktreeId, collapseAllDirs, hasNameFilter, isFilesViewActive])
  const handleToggleDotfiles = useCallback(() => {
    if (activeWorktreeId) {
      toggleShowDotfilesForWorktree(activeWorktreeId)
    }
  }, [activeWorktreeId, toggleShowDotfilesForWorktree])
  const isMac = useMemo(() => navigator.userAgent.includes('Mac'), [])
  const selection = useFileExplorerSelection(rowProjection, isMac, openInOwner)
  const selectedNode = selection.selectedPath
    ? rowProjection.getRowByPath(selection.selectedPath)
    : null
  const handleToggleNameFilterDir = useCallback(
    (_worktreeId: string, dirPath: string) => {
      setNameFilterCollapsedPaths((current) =>
        getNextNameFilterCollapsedPaths(current, dirPath, rowExpandedPaths.has(dirPath))
      )
    },
    [rowExpandedPaths, setNameFilterCollapsedPaths]
  )
  const handleExpandNameFilterDir = useCallback(
    (dirPath: string) => {
      setNameFilterCollapsedPaths((current) =>
        getNameFilterCollapsedPathsAfterExpand(current, dirPath)
      )
    },
    [setNameFilterCollapsedPaths]
  )
  // Keep effects above the null-path return so transient missing ownership cannot reset cache guards or SSH generations.
  const paneState = useFileExplorerTreePaneState({
    onRevealOutsideRoot: rootNavigation.revealOutsideRoot,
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
    pathOwner: openInOwner
  })
  const { inlineInputState, rowScrolling } = paneState
  const project = useFileExplorerProjectView({
    repoName,
    view: explorerView,
    shellRef: rowScrolling.explorerShellRef,
    viewportRef: paneState.scrollRef,
    hasNameFilter,
    clearFilter: handleClearNameFilter
  })
  const rootChangeDisabled =
    Boolean(paneState.dragDrop.dragSourcePath) || paneState.dragDrop.isNativeDragOver
  const {
    bgMenuOpen,
    setBgMenuOpen,
    bgMenuPoint,
    handleExplorerBackgroundContextMenuCapture,
    handleExplorerBackgroundDoubleClick
  } = useFileExplorerBackgroundMenu({
    worktreePath: displayRootPath,
    displayDepth,
    inlineInput: inlineInputState.inlineInput,
    startNew: inlineInputState.startNew
  })

  useFileExplorerScopeTransition({
    displayRootPath,
    activeWorktreeId,
    paneState,
    selection,
    setBgMenuOpen
  })

  if (!worktreePath) {
    return <FileExplorerEmpty closeButton={closeButton} searching={!isFilesViewActive} />
  }

  return (
    <>
      <div
        ref={rowScrolling.setExplorerShellRef}
        data-mio-explorer-shell
        onKeyDown={(event) => {
          const viewport = paneState.scrollRef.current
          if (visibleFilesWorktreePath && viewport && !inlineInputState.inlineInput) {
            handleFileExplorerNameFilterKey(
              event,
              viewport,
              rowProjection,
              setNameFilterQuery,
              selection.setSingleSelectedPath,
              rowScrolling.scrollToIndex,
              project.showFilter,
              project.search.onClose
            )
          }
        }}
        data-selected-folder-relative-path={
          selectedNode?.isDirectory ? selectedNode.relativePath : undefined
        }
        className="flex min-h-0 flex-1 flex-col"
      >
        <FileExplorerToolbar
          repoName={repoName}
          projectMenu={project.menu}
          closeButton={closeButton}
          onExpand={
            project.islands && isFilesViewActive && !hasNameFilter
              ? getSelectedFolderExpansion(
                  selectedNode,
                  tree,
                  rowProjection,
                  expanded,
                  paneState.handlers.handleClick
                )
              : undefined
          }
          worktreePath={worktreePath}
          {...getRouteForLocalPathOpenOwner(openInOwner)}
          workspaceId={activeWorktreeId}
          activeEditorFilePath={activeEditorFilePath}
          refresh={manualRefresh}
          canRefresh={isFilesViewActive}
          canCollapseAll={canCollapseAll}
          onCollapseAll={handleCollapseAll}
          showGitIgnoredFilesToggle={activeRepoSupportsGit}
          showGitIgnoredFiles={showGitIgnoredFiles}
          onToggleGitIgnoredFiles={toggleGitIgnoredFiles}
          showDotfiles={showDotfiles}
          onToggleDotfiles={handleToggleDotfiles}
        />
        {(activeWorktree?.isSparse || rootOptions) && (
          <FileExplorerScopeNotice
            navigation={rootNavigation}
            folderWorkspace={!activeRepoSupportsGit}
            disabled={rootChangeDisabled}
            searching={!isFilesViewActive}
            sparse={!!activeWorktree?.isSparse}
          />
        )}
        <FileExplorerSearch
          {...project.search}
          searchPanel={searchPanel}
          nameFilter={{
            query: nameFilterQuery,
            scopeLabel: rootOptions?.find((option) => option.value === rootChoice)?.label,
            loading: nameFilterFiles.loading,
            onQueryChange: setNameFilterQuery,
            onClear: handleClearNameFilter
          }}
        />
        {project.showOpenFiles && activeWorktree && displayRootPath && (
          <FileExplorerOpenFiles
            workspace={activeWorktree}
            defaultOpen={project.islands}
            rootPath={displayRootPath}
            hidden={!visibleFilesWorktreePath || hasNameFilter}
          />
        )}
        {/* Layer Files/Contents in one body slot to retain heavy virtualized panes at full height. */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <FileExplorerFilesTreePane
            displayRootPath={displayRootPath}
            activeRepo={activeRepo}
            worktreePath={worktreePath}
            onFocusFolder={rootNavigation.focusFolder}
            explorerView={explorerView}
            activeEditorFilePath={activeEditorFilePath}
            hasNameFilter={hasNameFilter}
            nameFilterSource={nameFilterSource}
            nameFilterFiles={nameFilterFiles}
            handleExpandNameFilterDir={handleExpandNameFilterDir}
            tree={tree}
            selection={selection}
            paneState={paneState}
            rowProjection={rowProjection}
            ignoredByRelativePath={ignoredByRelativePath}
            rowExpandedPaths={rowExpandedPaths}
            visibleRowCount={visibleRowCount}
            handleExplorerBackgroundContextMenuCapture={handleExplorerBackgroundContextMenuCapture}
            handleExplorerBackgroundDoubleClick={handleExplorerBackgroundDoubleClick}
            wslHostUnavailable={wslHostUnavailable}
            stoppedWslHost={stoppedWslHost}
          />
          <div
            className={cn(
              'absolute inset-0 flex min-h-0 flex-col',
              explorerView !== 'search' && 'pointer-events-none invisible'
            )}
          >
            {searchPanel.activeWorktreeId ? (
              <SearchResultsPane {...searchPanel.resultsProps} />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                {t(
                  'auto.components.right.sidebar.Search.98c8435e36',
                  'Select a workspace to search'
                )}
              </div>
            )}
          </div>
        </div>
        {project.showLibraries &&
          visibleFilesWorktreePath &&
          !hasNameFilter &&
          displayRootPath === worktreePath && <FileExplorerLibraries workspace={activeWorktree} />}
      </div>

      <FileExplorerBackgroundMenu
        open={bgMenuOpen}
        onOpenChange={setBgMenuOpen}
        point={bgMenuPoint}
        worktreePath={displayRootPath ?? worktreePath}
        displayDepth={displayDepth}
        onStartNew={inlineInputState.startNew}
        onPasteFiles={paneState.pasteFiles}
      />
    </>
  )
})

function FileExplorer(props: FileExplorerProps): React.JSX.Element {
  const ownerKey = useAppStore((state) =>
    JSON.stringify(getFileExplorerOperationOwnerFromState(state, state.activeWorktreeId))
  )
  // Different hosts can expose the same path; their explorer caches must have separate lifetimes.
  return <FileExplorerFilesMemo key={ownerKey} {...props} />
}

export default React.memo(FileExplorer)

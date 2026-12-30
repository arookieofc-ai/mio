import React from 'react'
import { ChevronRight, CircleAlert, CircleSlash, Link, Loader2 } from 'lucide-react'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { cn } from '@/lib/class-names'
import { WorkspaceFileIcon } from '@/components/WorkspaceFileIcon'
import { FileExplorerIndentGuides } from '../../FileExplorerIndentGuides'
import {
  getFileExplorerRowPadding,
  type FileExplorerRowLayout
} from '../../file-explorer-row-layout'
import {
  encodeWorkspaceFilePaths,
  WORKSPACE_FILE_PATH_MIME,
  WORKSPACE_FILE_PATHS_MIME,
  writeWorkspaceFileDragSourceIfResolved,
  type WorkspaceFileDragSource
} from '@/lib/files/drop/workspace-file-drag'
import type { GitFileStatus } from '../../../../../../shared/git/status/git-status-types'
import { STATUS_LABELS } from '../../../../../../shared/git/status/git-status-labels'
import type { TreeNode } from '../tree/file-explorer-types'
import { useFileExplorerRowDrag } from '../mutations/useFileExplorerRowDrag'
import { useTranslate } from '@/i18n/use-translate'
import { CLOSE_ALL_CONTEXT_MENUS_EVENT } from '@/lib/overlay-interaction/close-all-context-menus'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { createMultiSelectDragGhost } from '../mutations/file-explorer-multi-drag-image'
import { canDragOutFile, writeFileExplorerDragOut } from '../mutations/file-explorer-drag-out'
import { FileExplorerRowContextMenu } from './file-explorer-row-context-menu'
import { TextTooltip } from '@/components/ui/tooltip'
import { getFileExplorerRowDepth } from '../tree/file-explorer-row-projection'
import { useAppStore } from '@/store/index'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { keybindingMatchesAction } from '../../../../../../shared/keybindings/matching'
import type { FileExplorerComparisonKind } from '../comparison/file-explorer-comparison-request'

export type FileExplorerRowProps = {
  layout: FileExplorerRowLayout
  node: TreeNode
  displayDepthOffset?: number
  highlightedGuideLevel?: number
  isExpanded: boolean
  isLoading: boolean
  /** Distinguish failed reads from empty folders. */
  loadError?: string | null
  isSelected: boolean
  isCut?: boolean
  isCurrent: boolean
  isFlashing: boolean
  selectedPaths: Set<string>
  nodeStatus: GitFileStatus | null
  statusColor: string | null
  isIgnored: boolean
  deleteShortcutLabel: string
  connectionId?: string | null
  sourceWorkspaceId?: string | null
  /** Resolved at dragstart so the virtualized list pays nothing per render. */
  resolveDragSourceOwner?: (
    paths: readonly string[]
  ) => Omit<WorkspaceFileDragSource, 'workspaceId'> | null
  runtimeDownloadContext?: RuntimeFileOperationArgs | null
  canOpenInMioBrowser: boolean
  canCollapseFolderSubtree: boolean
  targetDir: string
  targetDepth: number
  selectionSize: number
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
  onDoubleClick: () => void
  onViewFile: () => void
  onContextMenuSelect: () => void
  comparison?: { kind: FileExplorerComparisonKind; open: () => void }
  onCopyPaths: (pathKind: 'absolute' | 'relative') => void
  onCopyFiles?: () => void
  onCutFiles?: () => void
  onPasteFiles?: () => void
  onStartNew: (type: 'file' | 'folder', dir: string, depth: number) => void
  onStartRename: (node: TreeNode) => void
  onMoveToFolder?: () => void
  onDuplicate: (node: TreeNode) => void
  onAddFolderAsProject: () => void
  canAddAsProject: boolean
  onOpenInTerminal: () => void
  onRequestDelete: () => void
  onRequestSafeDelete?: () => void
  onCollapseFolderSubtree: () => void
  onFocusFolder?: () => void
  onExpandSubfolders?: () => void
  onFindInFolder: () => void
  fileOutline?: { open: boolean; toggle: () => void }
  onMoveDrop: (sourcePath: string, destDir: string) => void
  onDragTargetChange: (dir: string | null) => void
  onDragSourceChange: (path: string | null) => void
  onDragExpandDir: (dirPath: string) => void
  onNativeDragTargetChange: (dir: string | null) => void
  onNativeDragExpandDir: (dirPath: string) => void
}

/** Offsets visual indentation for a scoped tree without changing the node paths passed to file actions. */
export function FileExplorerRow({
  layout,
  node,
  displayDepthOffset = 0,
  highlightedGuideLevel,
  isExpanded,
  isLoading,
  loadError = null,
  isSelected,
  isCut,
  isCurrent,
  isFlashing,
  selectedPaths,
  nodeStatus,
  statusColor,
  isIgnored,
  deleteShortcutLabel,
  connectionId,
  sourceWorkspaceId,
  resolveDragSourceOwner,
  runtimeDownloadContext,
  canOpenInMioBrowser,
  canCollapseFolderSubtree,
  targetDir,
  targetDepth,
  selectionSize,
  onClick,
  onDoubleClick,
  onViewFile,
  onContextMenuSelect,
  comparison,
  onCopyPaths,
  onCopyFiles,
  onCutFiles,
  onPasteFiles,
  onStartNew,
  onStartRename,
  onMoveToFolder,
  onDuplicate,
  onAddFolderAsProject,
  canAddAsProject,
  onOpenInTerminal,
  onRequestDelete,
  onRequestSafeDelete,
  onCollapseFolderSubtree,
  onFocusFolder,
  onExpandSubfolders,
  onFindInFolder,
  fileOutline,
  onMoveDrop,
  onDragTargetChange,
  onDragSourceChange,
  onDragExpandDir,
  onNativeDragTargetChange,
  onNativeDragExpandDir
}: FileExplorerRowProps): React.JSX.Element {
  const t = useTranslate()
  const showLoadError = node.isDirectory && isExpanded && !isLoading && loadError !== null
  const rowDropDir = node.isDirectory ? node.path : targetDir
  const { setRowDragNode, handleDragOver, handleDragEnter, handleDragLeave, handleDrop } =
    useFileExplorerRowDrag({
      rowDropDir,
      isDirectory: node.isDirectory,
      nodePath: node.path,
      isExpanded,
      onDragTargetChange,
      onDragExpandDir,
      onNativeDragTargetChange,
      onNativeDragExpandDir,
      onMoveDrop
    })
  const visibleDepth = getFileExplorerRowDepth(node) - displayDepthOffset

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) {
          return
        }
        window.dispatchEvent(new Event(CLOSE_ALL_CONTEXT_MENUS_EVENT))
        onContextMenuSelect()
      }}
    >
      <ContextMenuTrigger asChild>
        <button
          onKeyDown={(event) => {
            if (
              onMoveToFolder &&
              keybindingMatchesAction(
                'fileExplorer.moveToFolder',
                event.nativeEvent,
                getShortcutPlatform(),
                useAppStore.getState().keybindings
              )
            ) {
              event.preventDefault()
              event.stopPropagation()
              onMoveToFolder()
            }
          }}
          data-file-explorer-row=""
          aria-description={isCut ? t('explorerCut.pending', 'Cut, ready to move') : undefined}
          data-cut={isCut || undefined}
          data-selected={isSelected ? 'true' : undefined}
          data-current={isCurrent ? 'true' : undefined}
          aria-current={isCurrent ? 'true' : undefined}
          aria-expanded={node.isDirectory ? isExpanded : undefined}
          aria-busy={isLoading || undefined}
          className={cn(
            'relative flex w-full select-none items-center gap-1.5 rounded-sm px-2 text-left text-xs transition-colors focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring',
            !isSelected && 'hover:bg-accent hover:text-foreground',
            isSelected && 'text-accent-foreground',
            isCut && '[&_[data-workspace-file-icon]]:opacity-50',
            isCurrent &&
              'before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-primary',
            isFlashing && 'bg-amber-400/20 ring-1 ring-inset ring-amber-400/70'
          )}
          style={{
            height: layout.height,
            paddingLeft: getFileExplorerRowPadding(visibleDepth, layout)
          }}
          ref={setRowDragNode}
          // The OS-drop owner reads the target folder here at drop time.
          data-file-explorer-drop-dir={rowDropDir}
          // Let wheel capture rescue scrolling Chromium swallows over draggable rows (file-explorer-drag-scroll-marker).
          data-explorer-draggable="true"
          draggable
          onDragStart={(event) => {
            const paths =
              selectedPaths.has(node.path) && selectedPaths.size > 1
                ? [...selectedPaths]
                : [node.path]
            event.dataTransfer.setData(WORKSPACE_FILE_PATH_MIME, node.path)
            if (paths.length > 1) {
              event.dataTransfer.setData(WORKSPACE_FILE_PATHS_MIME, encodeWorkspaceFilePaths(paths))
            }
            const sourceOwner = resolveDragSourceOwner?.(paths)
            writeWorkspaceFileDragSourceIfResolved(
              event.dataTransfer,
              sourceWorkspaceId,
              sourceOwner?.executionHostId,
              sourceOwner?.runtimeEnvironmentId
            )
            if (canDragOutFile(node, paths.length)) {
              writeFileExplorerDragOut(event.dataTransfer, node)
            }
            event.dataTransfer.effectAllowed = 'copyMove'
            onDragSourceChange(node.path)
            if (paths.length > 1) {
              const btn = event.currentTarget
              const rowW = btn.getBoundingClientRect().width
              const ghost = createMultiSelectDragGhost(paths, rowW)
              document.body.appendChild(ghost)
              event.dataTransfer.setDragImage(ghost, 12, 12)
              setTimeout(() => document.body.removeChild(ghost), 0)
            }
          }}
          onDragEnd={() => onDragSourceChange(null)}
          onDragOver={handleDragOver}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={(e) => onClick(e)}
          onDoubleClick={onDoubleClick}
        >
          {layout.classic && (
            <FileExplorerIndentGuides
              depth={visibleDepth}
              highlightedLevel={highlightedGuideLevel}
            />
          )}
          {node.isDirectory ? (
            <>
              <ChevronRight
                className={cn(
                  'shrink-0 text-muted-foreground motion-safe:transition-transform',
                  layout.classic ? 'size-3' : 'size-3.5',
                  isExpanded && 'rotate-90'
                )}
              />
              {isLoading ? (
                <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
              ) : showLoadError ? (
                <CircleAlert className="size-3 shrink-0 text-destructive" />
              ) : (
                <WorkspaceFileIcon
                  path={node.relativePath || node.name}
                  directory
                  open={isExpanded}
                />
              )}
            </>
          ) : (
            <>
              <span className={layout.classic ? 'size-3 shrink-0' : 'size-3.5 shrink-0'} />
              {node.isSymlink ? (
                <Link className="size-3 shrink-0 text-muted-foreground" />
              ) : (
                <WorkspaceFileIcon path={node.relativePath || node.name} />
              )}
            </>
          )}
          <span
            className={cn(
              'truncate',
              node.isDirectory && isExpanded && 'font-medium',
              isSelected && !nodeStatus && !isIgnored && !isCut && 'text-accent-foreground',
              isCut && 'text-muted-foreground',
              // Reserve space for italic overhang so truncation does not clip the final letter.
              isIgnored && 'italic pr-0.5'
            )}
            style={
              isCut
                ? undefined
                : nodeStatus
                  ? { color: statusColor ?? undefined }
                  : isIgnored
                    ? { color: 'var(--git-decoration-ignored)' }
                    : undefined
            }
          >
            {node.compactFolderLabel ?? node.name}
          </span>
          {showLoadError ? (
            <TextTooltip text={loadError}>
              <span className="w-0 flex-1 truncate text-destructive">{loadError}</span>
            </TextTooltip>
          ) : null}
          {nodeStatus ? (
            <span
              className="ml-auto shrink-0 text-[10px] font-semibold tracking-wide mr-2"
              style={{ color: statusColor ?? undefined }}
            >
              {STATUS_LABELS[nodeStatus]}
            </span>
          ) : isIgnored ? (
            <CircleSlash
              aria-label={t(
                'auto.components.right.sidebar.FileExplorerRow.e26010014a',
                'Ignored by .gitignore'
              )}
              className="ml-auto size-3 shrink-0 mr-2"
              style={{ color: 'var(--git-decoration-ignored)' }}
            />
          ) : null}
        </button>
      </ContextMenuTrigger>
      <FileExplorerRowContextMenu
        node={node}
        sourceWorkspaceId={sourceWorkspaceId}
        isExpanded={isExpanded}
        deleteShortcutLabel={deleteShortcutLabel}
        connectionId={connectionId}
        runtimeDownloadContext={runtimeDownloadContext}
        canOpenInMioBrowser={canOpenInMioBrowser}
        canCollapseFolderSubtree={canCollapseFolderSubtree}
        targetDir={targetDir}
        targetDepth={targetDepth}
        selectionSize={selectionSize}
        onViewFile={onViewFile}
        comparison={comparison}
        onCopyPaths={onCopyPaths}
        onCopyFiles={onCopyFiles}
        onCutFiles={onCutFiles}
        onPasteFiles={onPasteFiles}
        onStartNew={onStartNew}
        onStartRename={onStartRename}
        onMoveToFolder={onMoveToFolder}
        onDuplicate={onDuplicate}
        onAddFolderAsProject={onAddFolderAsProject}
        canAddAsProject={canAddAsProject}
        onOpenInTerminal={onOpenInTerminal}
        onRequestDelete={onRequestDelete}
        onRequestSafeDelete={onRequestSafeDelete}
        onCollapseFolderSubtree={onCollapseFolderSubtree}
        onFocusFolder={onFocusFolder}
        onExpandSubfolders={onExpandSubfolders}
        onFindInFolder={onFindInFolder}
        fileOutline={fileOutline}
      />
    </ContextMenu>
  )
}

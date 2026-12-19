import React, { useState } from 'react'
import type { Virtualizer } from '@tanstack/react-virtual'
import { dirname } from '@/lib/path'
import { useAppStore } from '@/store/index'
import { selectFileExplorerRowLayout } from '../../file-explorer-row-layout'
import { cn } from '@/lib/class-names'
import type { GitFileStatus } from '../../../../../../shared/git/status/git-status-types'
import { FileExplorerRow } from './FileExplorerRow'
import { InlineInputRow, type InlineInput } from '../mutations/file-explorer-inline-input-row'
import { STATUS_COLORS } from '../../../../lib/source-control/paths/git-path-decoration'
import {
  getPathDecoration,
  shouldShowIgnoredDecoration
} from '../../../../../../shared/git/status/git-path-decoration'
import type { DirCache, TreeNode } from '../tree/file-explorer-types'
import {
  getFileExplorerRowDepth,
  type FileExplorerRowProjection
} from '../tree/file-explorer-row-projection'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { resolveFileExplorerDragSourceOwner } from '../tree/file-explorer-cached-node'
import {
  expandFileExplorerSubfolders,
  getSubfolderExpansion
} from '../tree/file-explorer-subfolder-expansion'
import { canFocusExplorerFolder } from '../navigation/file-explorer-display-root'
import type { PasteFileExplorerClipboard } from '../mutations/use-file-explorer-clipboard-paste'
import { FileExplorerFileOutline } from '../tree/FileExplorerFileOutline'
import { shouldShowFileStructureAction } from './file-explorer-row-action-visibility'
import { FileExplorerComparisonDialog } from '../comparison/FileExplorerComparisonDialog'
import { FileExplorerDirectoryComparisonDialog } from '../comparison/FileExplorerDirectoryComparisonDialog'
import { explorerTransferSourceAllowed } from '../mutations/file-explorer-transfer-destination'
import type { useExplorerTransferDialog } from '../mutations/use-explorer-transfer-dialog'
import {
  selectExplorerComparison,
  type FileExplorerComparisonKind,
  type FileExplorerComparisonRequest
} from '../comparison/file-explorer-comparison-request'

type FileExplorerVirtualRowsProps = {
  virtualizer: Virtualizer<HTMLDivElement, Element>
  inlineInputIndex: number
  rowProjection: FileExplorerRowProjection
  displayDepthOffset?: number
  workspaceRoot?: string | null
  inlineInput: InlineInput | null
  handleInlineSubmit: (value: string) => void
  dismissInlineInput: () => void
  folderStatusByRelativePath: Map<string, GitFileStatus | null>
  statusByRelativePath: Map<string, GitFileStatus>
  ignoredByRelativePath: Set<string>
  expanded: Set<string>
  canCollapseFolderSubtree?: boolean
  loadingDirPaths: ReadonlySet<string>
  selectedPath: string | null
  selectedPaths: Set<string>
  activeEditorFilePath: string | null
  flashingPath: string | null
  deleteShortcutLabel: string
  connectionId?: string | null
  sourceWorkspaceId?: string | null
  /** Cached ownership for selected paths hidden by collapse or filtering. */
  dirCache?: Record<string, DirCache>
  runtimeDownloadContext?: RuntimeFileOperationArgs | null
  canOpenInMioBrowser?: (filePath: string) => boolean
  onClick: (node: TreeNode, event: React.MouseEvent<HTMLButtonElement>) => void
  onDoubleClick: (node: TreeNode) => void
  onViewFile: (node: TreeNode) => void
  onContextMenuSelect: (node: TreeNode) => void
  onCopyPaths: (node: TreeNode, pathKind: 'absolute' | 'relative') => void
  pasteFiles?: PasteFileExplorerClipboard
  onStartNew: (type: 'file' | 'folder', parentPath: string, depth: number) => void
  onStartRename: (node: TreeNode) => void
  onDuplicate: (node: TreeNode) => void
  onAddFolderAsProject: (node: TreeNode) => void
  canAddFolderAsProject: (node: TreeNode) => boolean
  onOpenInTerminal: (node: TreeNode) => void
  onRequestDelete: (node: TreeNode) => void
  onRequestSafeDelete?: (node: TreeNode) => void
  onCollapseFolderSubtree: (node: TreeNode) => void
  onFocusFolder?: (node: TreeNode) => void
  onFindInFolder: (node: TreeNode) => void
  onMoveDrop: (sourcePath: string, destDir: string) => void
  transfer: Pick<
    ReturnType<typeof useExplorerTransferDialog>,
    'open' | 'copyFiles' | 'cutFiles' | 'cutPaths'
  >
  onRestoreFocus: () => void
  onDragTargetChange: (dir: string | null) => void
  onDragSourceChange: (path: string | null) => void
  onDragExpandDir: (dirPath: string) => void
  onNativeDragTargetChange: (dir: string | null) => void
  onNativeDragExpandDir: (dirPath: string) => void
  dropTargetDir: string | null
  dragSourcePath: string | null
  nativeDropTargetDir: string | null
}

export function FileExplorerVirtualRows(props: FileExplorerVirtualRowsProps): React.JSX.Element {
  const {
    virtualizer,
    inlineInputIndex,
    rowProjection,
    displayDepthOffset = 0,
    workspaceRoot,
    inlineInput,
    handleInlineSubmit,
    dismissInlineInput,
    folderStatusByRelativePath,
    statusByRelativePath,
    ignoredByRelativePath,
    expanded,
    canCollapseFolderSubtree = true,
    loadingDirPaths,
    selectedPath,
    selectedPaths,
    activeEditorFilePath,
    flashingPath,
    deleteShortcutLabel,
    connectionId,
    sourceWorkspaceId,
    dirCache,
    runtimeDownloadContext,
    canOpenInMioBrowser = () => false,
    onClick,
    onDoubleClick,
    onViewFile,
    onContextMenuSelect,
    onCopyPaths,
    pasteFiles,
    onStartNew,
    onStartRename,
    onDuplicate,
    onAddFolderAsProject,
    canAddFolderAsProject,
    onOpenInTerminal,
    onRequestDelete,
    onRequestSafeDelete,
    onCollapseFolderSubtree,
    onFocusFolder,
    onFindInFolder,
    onMoveDrop,
    transfer,
    onRestoreFocus,
    onDragTargetChange,
    onDragSourceChange,
    onDragExpandDir,
    onNativeDragTargetChange,
    onNativeDragExpandDir,
    dropTargetDir,
    dragSourcePath,
    nativeDropTargetDir
  } = props

  const layout = useAppStore(selectFileExplorerRowLayout)
  const [outlineKey, setOutlineKey] = useState<string | null>(null)
  const [comparison, setComparison] = useState<
    (FileExplorerComparisonRequest & { kind: FileExplorerComparisonKind }) | null
  >(null)
  const comparePair =
    sourceWorkspaceId && workspaceRoot && selectedPaths.size === 2
      ? selectExplorerComparison(
          Array.from(selectedPaths).flatMap((path) => rowProjection.getRowByPath(path) ?? [])
        )
      : null
  const ComparisonDialog =
    comparison?.kind === 'folders'
      ? FileExplorerDirectoryComparisonDialog
      : FileExplorerComparisonDialog
  const visibleSelectionCount = rowProjection.countVisiblePaths(selectedPaths)
  const selected = selectedPath ? rowProjection.getRowByPath(selectedPath) : null
  const selectedBranch =
    selected?.isDirectory && expanded.has(selected.path)
      ? selected
      : selected && rowProjection.getRowByPath(dirname(selected.path))
  const branchPrefix = selectedBranch ? `${selectedBranch.relativePath}/` : null
  const branchLevel = selectedBranch
    ? getFileExplorerRowDepth(selectedBranch) - displayDepthOffset
    : undefined
  // Resolve only at dragstart; row virtualization renders on every scroll frame.
  const resolveSourceOwner = (paths: readonly string[]) =>
    resolveFileExplorerDragSourceOwner(rowProjection, dirCache, paths)

  return (
    <div
      className="relative my-2 w-full in-data-[islands]:mt-0.5"
      style={{ height: `${virtualizer.getTotalSize()}px` }}
    >
      {comparison &&
        comparison.worktreeId === sourceWorkspaceId &&
        comparison.root === workspaceRoot && (
          <ComparisonDialog
            request={comparison}
            onClose={() => setComparison(null)}
            onOpenFile={onViewFile}
            onRestoreFocus={onRestoreFocus}
          />
        )}
      {virtualizer.getVirtualItems().map((vItem) => {
        const isInlineRow = inlineInputIndex >= 0 && vItem.index === inlineInputIndex
        const rowIndex =
          !isInlineRow && inlineInputIndex >= 0 && vItem.index > inlineInputIndex
            ? vItem.index - 1
            : vItem.index
        const node = isInlineRow ? null : rowProjection.getRowAtIndex(rowIndex)
        if (!isInlineRow && !node) {
          return null
        }

        const showInline =
          isInlineRow ||
          (inlineInput?.type === 'rename' && node && inlineInput.existingPath === node.path)
        const inlineDepth = isInlineRow
          ? inlineInput!.depth
          : node
            ? getFileExplorerRowDepth(node)
            : 0

        if (showInline) {
          return (
            <div
              key={vItem.key}
              data-index={vItem.index}
              ref={virtualizer.measureElement}
              className="absolute left-0 right-0"
              style={{ transform: `translateY(${vItem.start}px)` }}
            >
              <InlineInputRow
                layout={layout}
                depth={inlineDepth - displayDepthOffset}
                inlineInput={inlineInput!}
                onSubmit={handleInlineSubmit}
                onCancel={dismissInlineInput}
              />
            </div>
          )
        }

        const n = node!
        const fileOutlineKey =
          sourceWorkspaceId && workspaceRoot && shouldShowFileStructureAction(n)
            ? JSON.stringify([sourceWorkspaceId, workspaceRoot, n.operationOwner, n.path])
            : null
        const showOutline = fileOutlineKey !== null && outlineKey === fileOutlineKey
        // Paths are already normalized at construction; avoid two redundant regexes per row render.
        const normalizedRelativePath = n.relativePath
        const nodeStatus = n.isDirectory
          ? getPathDecoration(folderStatusByRelativePath, normalizedRelativePath)
          : getPathDecoration(statusByRelativePath, normalizedRelativePath)
        const isIgnored = shouldShowIgnoredDecoration(
          nodeStatus,
          ignoredByRelativePath,
          normalizedRelativePath
        )

        const rowParentDir = n.isDirectory ? n.path : dirname(n.path)
        const sourceParentDir = dragSourcePath ? dirname(dragSourcePath) : null
        const isInDropTarget =
          (dropTargetDir != null &&
            dropTargetDir === rowParentDir &&
            dropTargetDir !== sourceParentDir) ||
          (nativeDropTargetDir != null && nativeDropTargetDir === rowParentDir)
        const subfolders =
          canCollapseFolderSubtree && sourceWorkspaceId
            ? getSubfolderExpansion(n, dirCache?.[n.path], rowProjection, expanded)
            : []
        return (
          <div
            key={vItem.key}
            data-index={vItem.index}
            ref={virtualizer.measureElement}
            className={cn('absolute left-0 right-0', isInDropTarget && 'bg-border')}
            style={{ transform: `translateY(${vItem.start}px)` }}
          >
            <FileExplorerRow
              layout={layout}
              displayDepthOffset={displayDepthOffset}
              highlightedGuideLevel={
                branchPrefix && normalizedRelativePath.startsWith(branchPrefix)
                  ? branchLevel
                  : undefined
              }
              node={n}
              isExpanded={expanded.has(n.path)}
              isLoading={n.isDirectory && loadingDirPaths.has(n.path)}
              loadError={n.isDirectory ? (dirCache?.[n.path]?.error ?? null) : null}
              isSelected={selectedPaths.has(n.path)}
              isCut={transfer.cutPaths?.has(n.path)}
              isCurrent={activeEditorFilePath === n.path}
              selectedPaths={selectedPaths}
              isFlashing={flashingPath === n.path}
              nodeStatus={nodeStatus}
              statusColor={nodeStatus ? STATUS_COLORS[nodeStatus] : null}
              isIgnored={isIgnored}
              deleteShortcutLabel={deleteShortcutLabel}
              connectionId={connectionId}
              sourceWorkspaceId={sourceWorkspaceId}
              resolveDragSourceOwner={resolveSourceOwner}
              runtimeDownloadContext={runtimeDownloadContext}
              canOpenInMioBrowser={canOpenInMioBrowser(n.path)}
              canCollapseFolderSubtree={canCollapseFolderSubtree}
              targetDir={n.isDirectory ? n.path : dirname(n.path)}
              targetDepth={getFileExplorerRowDepth(n) + (n.isDirectory ? 1 : 0)}
              selectionSize={selectedPaths.has(n.path) ? visibleSelectionCount : 1}
              onClick={(event) => onClick(n, event)}
              onDoubleClick={() => onDoubleClick(n)}
              onViewFile={() => onViewFile(n)}
              onContextMenuSelect={() => onContextMenuSelect(n)}
              comparison={
                comparePair && selectedPaths.has(n.path) && sourceWorkspaceId && workspaceRoot
                  ? {
                      kind: comparePair.kind,
                      open: () =>
                        setComparison({
                          ...comparePair,
                          worktreeId: sourceWorkspaceId,
                          root: workspaceRoot
                        })
                    }
                  : undefined
              }
              onCopyPaths={(pathKind) => onCopyPaths(n, pathKind)}
              onCopyFiles={
                pasteFiles && explorerTransferSourceAllowed(n, 'copy')
                  ? () => transfer.copyFiles(n)
                  : undefined
              }
              onCutFiles={
                pasteFiles && explorerTransferSourceAllowed(n, 'move')
                  ? () => transfer.cutFiles(n)
                  : undefined
              }
              onPasteFiles={
                pasteFiles && n.isDirectory && !n.isSymlink && !n.outsideProject
                  ? () => pasteFiles(n)
                  : undefined
              }
              onStartNew={onStartNew}
              onStartRename={onStartRename}
              onMoveToFolder={
                workspaceRoot && sourceWorkspaceId && explorerTransferSourceAllowed(n, 'move')
                  ? () => transfer.open(n)
                  : undefined
              }
              onDuplicate={onDuplicate}
              onAddFolderAsProject={() => onAddFolderAsProject(n)}
              canAddAsProject={canAddFolderAsProject(n)}
              onOpenInTerminal={() => onOpenInTerminal(n)}
              onRequestDelete={() => onRequestDelete(n)}
              onRequestSafeDelete={onRequestSafeDelete && (() => onRequestSafeDelete(n))}
              onCollapseFolderSubtree={() => onCollapseFolderSubtree(n)}
              onFocusFolder={
                onFocusFolder && canFocusExplorerFolder(n) ? () => onFocusFolder(n) : undefined
              }
              onExpandSubfolders={
                sourceWorkspaceId && subfolders.length
                  ? () => expandFileExplorerSubfolders(sourceWorkspaceId, n, subfolders)
                  : undefined
              }
              onFindInFolder={() => onFindInFolder(n)}
              fileOutline={
                fileOutlineKey
                  ? {
                      open: showOutline,
                      toggle: () => setOutlineKey(showOutline ? null : fileOutlineKey)
                    }
                  : undefined
              }
              onMoveDrop={onMoveDrop}
              onDragTargetChange={onDragTargetChange}
              onDragSourceChange={onDragSourceChange}
              onDragExpandDir={onDragExpandDir}
              onNativeDragTargetChange={onNativeDragTargetChange}
              onNativeDragExpandDir={onNativeDragExpandDir}
            />
            {showOutline && sourceWorkspaceId && workspaceRoot && (
              <FileExplorerFileOutline
                key={fileOutlineKey}
                layout={layout}
                node={n}
                worktreeId={sourceWorkspaceId}
                root={workspaceRoot}
                depth={getFileExplorerRowDepth(n) - displayDepthOffset + 1}
                onClose={() => setOutlineKey(null)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

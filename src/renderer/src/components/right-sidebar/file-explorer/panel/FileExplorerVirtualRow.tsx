import React from 'react'
import type { TreeNode } from '../tree/file-explorer-types'
import { FileExplorerRow, type FileExplorerRowProps } from './FileExplorerRow'
import { explorerTransferSourceAllowed } from '../mutations/file-explorer-transfer-destination'
import { canFocusExplorerFolder } from '../navigation/file-explorer-display-root'
import type { FileExplorerComparisonKind } from '../comparison/file-explorer-comparison-request'

type NodeActions = {
  onClick: (node: TreeNode, event: React.MouseEvent<HTMLButtonElement>) => void
  onDoubleClick: (node: TreeNode) => void
  onViewFile: (node: TreeNode) => void
  onContextMenuSelect: (node: TreeNode) => void
  onCopyPaths: (node: TreeNode, pathKind: 'absolute' | 'relative') => void
  onCopyFiles: (node: TreeNode) => void
  onCutFiles: (node: TreeNode) => void
  onPasteFiles: (node: TreeNode) => boolean
  onMoveToFolder: (node: TreeNode) => void
  onAddFolderAsProject: (node: TreeNode) => void
  onOpenInTerminal: (node: TreeNode) => void
  onRequestDelete: (node: TreeNode) => void
  onRequestSafeDelete: (node: TreeNode) => void
  onCollapseFolderSubtree: (node: TreeNode) => void
  onFocusFolder: (node: TreeNode) => void
  onExpandSubfolders: (node: TreeNode) => void
  onFindInFolder: (node: TreeNode) => void
  onOpenComparison: (nodes: readonly [TreeNode, TreeNode], kind: FileExplorerComparisonKind) => void
  onToggleOutline: (key: string) => void
}

export type VirtualFileExplorerRowProps = Omit<
  FileExplorerRowProps,
  keyof NodeActions | 'comparison' | 'fileOutline'
> &
  NodeActions & {
    hasPasteFiles: boolean
    hasSafeDelete: boolean
    canFocusFolder: boolean
    hasSubfolders: boolean
    compareKind: FileExplorerComparisonKind | null
    compareNodes: readonly [TreeNode, TreeNode] | null
    fileOutlineKey: string | null
    outlineOpen: boolean
    workspaceRoot?: string | null
  }

export const NO_DRAG_SELECTION = new Set<string>()

// Bind actions inside the memoized row so scrolling only creates handlers for new rows.
export const VirtualFileExplorerRow = React.memo(function VirtualFileExplorerRow({
  node,
  isSelected,
  sourceWorkspaceId,
  workspaceRoot,
  hasPasteFiles,
  hasSafeDelete,
  canFocusFolder,
  hasSubfolders,
  compareKind,
  compareNodes,
  fileOutlineKey,
  outlineOpen,
  onClick,
  onDoubleClick,
  onViewFile,
  onContextMenuSelect,
  onCopyPaths,
  onCopyFiles,
  onCutFiles,
  onPasteFiles,
  onMoveToFolder,
  onAddFolderAsProject,
  onOpenInTerminal,
  onRequestDelete,
  onRequestSafeDelete,
  onCollapseFolderSubtree,
  onFocusFolder,
  onExpandSubfolders,
  onFindInFolder,
  onOpenComparison,
  onToggleOutline,
  ...row
}: VirtualFileExplorerRowProps) {
  return (
    <FileExplorerRow
      {...row}
      node={node}
      isSelected={isSelected}
      sourceWorkspaceId={sourceWorkspaceId}
      comparison={
        isSelected && compareKind && compareNodes && sourceWorkspaceId && workspaceRoot
          ? { kind: compareKind, open: () => onOpenComparison(compareNodes, compareKind) }
          : undefined
      }
      onClick={(event) => onClick(node, event)}
      onDoubleClick={() => onDoubleClick(node)}
      onViewFile={() => onViewFile(node)}
      onContextMenuSelect={() => onContextMenuSelect(node)}
      onCopyPaths={(pathKind) => onCopyPaths(node, pathKind)}
      onCopyFiles={
        hasPasteFiles && explorerTransferSourceAllowed(node, 'copy')
          ? () => onCopyFiles(node)
          : undefined
      }
      onCutFiles={
        hasPasteFiles && explorerTransferSourceAllowed(node, 'move')
          ? () => onCutFiles(node)
          : undefined
      }
      onPasteFiles={
        hasPasteFiles && node.isDirectory && !node.isSymlink && !node.outsideProject
          ? () => onPasteFiles(node)
          : undefined
      }
      onMoveToFolder={
        workspaceRoot && sourceWorkspaceId && explorerTransferSourceAllowed(node, 'move')
          ? () => onMoveToFolder(node)
          : undefined
      }
      onAddFolderAsProject={() => onAddFolderAsProject(node)}
      onOpenInTerminal={() => onOpenInTerminal(node)}
      onRequestDelete={() => onRequestDelete(node)}
      onRequestSafeDelete={hasSafeDelete ? () => onRequestSafeDelete(node) : undefined}
      onCollapseFolderSubtree={() => onCollapseFolderSubtree(node)}
      onFocusFolder={
        canFocusFolder && canFocusExplorerFolder(node) ? () => onFocusFolder(node) : undefined
      }
      onExpandSubfolders={
        sourceWorkspaceId && hasSubfolders ? () => onExpandSubfolders(node) : undefined
      }
      onFindInFolder={() => onFindInFolder(node)}
      fileOutline={
        fileOutlineKey
          ? { open: outlineOpen, toggle: () => onToggleOutline(fileOutlineKey) }
          : undefined
      }
    />
  )
})

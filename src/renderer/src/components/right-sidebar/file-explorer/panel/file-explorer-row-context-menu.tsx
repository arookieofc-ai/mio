import { preventSecondaryMenuSelection } from '@/components/ui/prevent-secondary-menu-selection'
import React, { useCallback } from 'react'
import {
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File,
  FileDiff,
  FilePlus,
  Files,
  FolderPlus,
  FolderInput,
  FolderTree,
  Globe,
  ListCollapse,
  ListTree,
  Pencil,
  Scissors,
  Search,
  ShieldCheck,
  SquareTerminal,
  Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut
} from '@/components/ui/context-menu'
import { useAppStore } from '@/store/index'
import { useOptionalShortcutLabel, useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { detectLanguage } from '../../../../../../shared/editor-language/editor-language-detect'
import { openFileInBrowserTab } from '@/lib/browser/documents/file-preview'
import { useTranslate } from '@/i18n/use-translate'
import { LocalOnlyMenuHint } from '@/components/ui/local-only-menu-hint'
import {
  getRevealInFileManagerLabel,
  getWorkspaceFileRevealOwner,
  revealInFileManager
} from '@/lib/files/os-open/reveal-in-file-manager'
import { isRevealOrEditorOpenBlocked } from '@/lib/files/os-open/local-path-open-guard'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { OpenInContextSubmenu } from '../../../file-actions/OpenInContextSubmenu'
import type { TreeNode } from '../tree/file-explorer-types'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import type { FileExplorerComparisonKind } from '../comparison/file-explorer-comparison-request'
import { FileExplorerBookmarkMenuItem } from './FileExplorerBookmarkMenuItem'
import {
  shouldShowCollapseFolderAction,
  shouldShowCopyFileAction,
  shouldShowFindInFolderAction,
  shouldShowOpenInTerminalAction,
  shouldShowRemoteDownloadAction,
  shouldShowViewFileAction
} from './file-explorer-row-action-visibility'
import { copyFileToOsClipboard, downloadRemoteFile } from './file-explorer-row-file-transfer'
import { canCheckFileDeleteUsages } from '../mutations/file-explorer-safe-delete'
import { fileExplorerNodeTabRelativePath } from '../tree/file-explorer-directory-listing'

const isMac = navigator.userAgent.includes('Mac')

export type FileExplorerRowContextMenuProps = {
  node: TreeNode
  isExpanded: boolean
  deleteShortcutLabel: string
  connectionId?: string | null
  sourceWorkspaceId?: string | null
  runtimeDownloadContext?: RuntimeFileOperationArgs | null
  canOpenInMioBrowser: boolean
  canCollapseFolderSubtree: boolean
  targetDir: string
  targetDepth: number
  selectionSize: number
  onViewFile: () => void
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
}

export function FileExplorerRowContextMenu(
  props: FileExplorerRowContextMenuProps
): React.JSX.Element {
  const {
    node,
    connectionId,
    runtimeDownloadContext,
    canCollapseFolderSubtree,
    targetDir,
    targetDepth,
    selectionSize,
    comparison,
    onCopyPaths,
    onCopyFiles,
    onCutFiles,
    onPasteFiles,
    onStartNew,
    onStartRename,
    onMoveToFolder,
    onDuplicate,
    canAddAsProject,
    onRequestSafeDelete,
    onFocusFolder,
    onExpandSubfolders,
    fileOutline
  } = props
  const t = useTranslate()
  const openMarkdownPreview = useAppStore((s) => s.openMarkdownPreview)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const copyPathShortcutLabel = useShortcutLabel('fileExplorer.copyPath')
  const copyRelativePathShortcutLabel = useShortcutLabel('fileExplorer.copyRelativePath')
  const findInFolderShortcutLabel = useShortcutLabel('sidebar.search.toggle')
  const moveShortcutLabel = useOptionalShortcutLabel('fileExplorer.moveToFolder')
  const copyShortcut = useOptionalShortcutLabel('fileExplorer.copyFiles')
  const cutShortcut = useOptionalShortcutLabel('fileExplorer.cutFiles')
  const pasteShortcut = useOptionalShortcutLabel('fileExplorer.pasteFiles')
  const showRemoteDownloadAction = shouldShowRemoteDownloadAction(
    node,
    connectionId,
    runtimeDownloadContext
  )
  const showCopyFileAction = shouldShowCopyFileAction(node, connectionId, selectionSize)
  const revealOwner = useAppStore((s) =>
    getWorkspaceFileRevealOwner(s, s.activeWorktreeId, {
      connectionId,
      runtimeEnvironmentId: runtimeEnvironmentIdOrLocalUnlessTwin(s, s.activeWorktreeId)
    })
  )
  const revealBlocked = isRevealOrEditorOpenBlocked(revealOwner)
  // Why: only opened files save outside projects; main refuses tree edits under an outside folder link.
  const writesBlocked = node.outsideProject === true
  const handleOpenInMioBrowser = useCallback(() => {
    if (!activeWorktreeId) {
      return
    }
    const result = openFileInBrowserTab({ filePath: node.path, worktreeId: activeWorktreeId })
    if (result.status === 'unsupported') {
      toast.error(result.message)
    }
  }, [activeWorktreeId, node.path])
  const handleDownload = useCallback(() => {
    // The runtime serves the bytes; a bare SSH connection id no longer has a route.
    const downloadTarget = runtimeDownloadContext ?? connectionId
    if (!downloadTarget) {
      return
    }
    void downloadRemoteFile(node, downloadTarget)
  }, [connectionId, node, runtimeDownloadContext])
  const handleCopyFile = useCallback(() => {
    void copyFileToOsClipboard(node, connectionId)
  }, [connectionId, node])

  return (
    <ContextMenuContent
      className="min-w-64"
      onPointerUpCapture={preventSecondaryMenuSelection}
      onCloseAutoFocus={(e) => e.preventDefault()}
    >
      <ContextMenuItem
        disabled={writesBlocked}
        onSelect={() => onStartNew('file', targetDir, targetDepth)}
      >
        <FilePlus />
        {t('auto.components.right.sidebar.FileExplorerRow.37c875d827', 'New File')}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={writesBlocked}
        onSelect={() => onStartNew('folder', targetDir, targetDepth)}
      >
        <FolderPlus />
        {t('auto.components.right.sidebar.FileExplorerRow.f61af83316', 'New Folder')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      {onCopyFiles && (
        <ContextMenuItem onSelect={onCopyFiles}>
          <Copy />
          {t('auto.components.right.sidebar.FileExplorerRow.98a79948b3', 'Copy')}
          {copyShortcut && <ContextMenuShortcut>{copyShortcut}</ContextMenuShortcut>}
        </ContextMenuItem>
      )}
      {onCutFiles && (
        <ContextMenuItem onSelect={onCutFiles}>
          <Scissors />
          {t('explorerCut.action', 'Cut')}
          {cutShortcut && <ContextMenuShortcut>{cutShortcut}</ContextMenuShortcut>}
        </ContextMenuItem>
      )}
      {onPasteFiles && (
        <ContextMenuItem onSelect={onPasteFiles}>
          <ClipboardPaste />
          {t('fileExplorerPaste.action', 'Paste Files')}
          {pasteShortcut && <ContextMenuShortcut>{pasteShortcut}</ContextMenuShortcut>}
        </ContextMenuItem>
      )}
      {showCopyFileAction && (
        <ContextMenuItem onSelect={handleCopyFile}>
          <Copy />
          {t('explorerCopy.system', 'Copy to System Clipboard')}
        </ContextMenuItem>
      )}
      <ContextMenuItem onSelect={() => onCopyPaths('absolute')}>
        <Copy />
        {selectionSize > 1
          ? t('auto.components.right.sidebar.FileExplorerRow.f9d7ca753d', 'Copy Paths')
          : t('auto.components.right.sidebar.FileExplorerRow.b5d436aa30', 'Copy Path')}
        {copyPathShortcutLabel !== 'Unassigned' ? (
          <ContextMenuShortcut>{copyPathShortcutLabel}</ContextMenuShortcut>
        ) : null}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => onCopyPaths('relative')}>
        <Copy />
        {selectionSize > 1
          ? t('auto.components.right.sidebar.FileExplorerRow.42e10cbf57', 'Copy Relative Paths')
          : t('auto.components.right.sidebar.FileExplorerRow.66a29dde82', 'Copy Relative Path')}
        {copyRelativePathShortcutLabel !== 'Unassigned' ? (
          <ContextMenuShortcut>{copyRelativePathShortcutLabel}</ContextMenuShortcut>
        ) : null}
      </ContextMenuItem>
      {!node.isDirectory && (
        <ContextMenuItem disabled={writesBlocked} onSelect={() => onDuplicate(node)}>
          <Files />
          {t('auto.components.right.sidebar.FileExplorerRow.0fec99bfd7', 'Duplicate')}
        </ContextMenuItem>
      )}
      {canAddAsProject && (
        <ContextMenuItem onSelect={props.onAddFolderAsProject}>
          <FolderPlus />
          {t('auto.components.right.sidebar.FileExplorerRow.1bb9be455c', 'Add as Project...')}
        </ContextMenuItem>
      )}
      {shouldShowOpenInTerminalAction(node) && (
        <ContextMenuItem onSelect={props.onOpenInTerminal}>
          <SquareTerminal />
          {t('auto.components.right.sidebar.FileExplorerRow.e887fa4b2e', 'Open in Terminal')}
        </ContextMenuItem>
      )}
      {shouldShowViewFileAction(node) && (
        <ContextMenuItem onSelect={props.onViewFile}>
          <File />
          {t('auto.components.right.sidebar.FileExplorerRow.1d8e182c32', 'View File')}
        </ContextMenuItem>
      )}
      {comparison && (
        <ContextMenuItem onSelect={comparison.open}>
          <FileDiff />
          {comparison.kind === 'folders'
            ? t('directoryCompare.title', 'Compare Directories')
            : t('fileCompare.title', 'Compare Files')}
        </ContextMenuItem>
      )}
      {selectionSize === 1 && (
        <FileExplorerBookmarkMenuItem node={node} sourceWorkspaceId={props.sourceWorkspaceId} />
      )}
      {fileOutline && (
        <ContextMenuItem onSelect={fileOutline.toggle}>
          <ListTree />
          {fileOutline.open
            ? t('fileExplorerOutline.hide', 'Hide File Structure')
            : t('fileExplorerOutline.show', 'Show File Structure')}
        </ContextMenuItem>
      )}
      {!node.isDirectory && activeWorktreeId && props.canOpenInMioBrowser && (
        <ContextMenuItem onSelect={handleOpenInMioBrowser}>
          <Globe />
          {t('auto.components.right.sidebar.FileExplorerRow.dd112c81d2', 'Open in Mio Browser')}
        </ContextMenuItem>
      )}
      {!node.isDirectory && activeWorktreeId && detectLanguage(node.path) === 'markdown' && (
        <ContextMenuItem
          onSelect={() =>
            openMarkdownPreview({
              filePath: node.path,
              relativePath: fileExplorerNodeTabRelativePath(node),
              worktreeId: activeWorktreeId,
              language: 'markdown'
            })
          }
        >
          <Eye />
          {t('auto.components.right.sidebar.FileExplorerRow.d87a4c42e1', 'Open Markdown Preview')}
        </ContextMenuItem>
      )}
      {showRemoteDownloadAction && (
        <ContextMenuItem onSelect={handleDownload}>
          <Download />
          {node.isDirectory
            ? t('auto.components.right.sidebar.FileExplorerRow.7ac885bd2f', 'Download Folder')
            : t('auto.components.right.sidebar.FileExplorerRow.c2112579f6', 'Download')}
        </ContextMenuItem>
      )}
      {onFocusFolder && (
        <ContextMenuItem onSelect={onFocusFolder}>
          <FolderTree />
          {t('fileExplorer.focusFolder', 'Focus Folder')}
        </ContextMenuItem>
      )}
      {onExpandSubfolders && (
        <ContextMenuItem onSelect={onExpandSubfolders}>
          <ListTree />
          {t('fileExplorer.expandSubfolders', 'Expand Subfolders')}
        </ContextMenuItem>
      )}
      {canCollapseFolderSubtree && shouldShowCollapseFolderAction(node, props.isExpanded) && (
        <ContextMenuItem onSelect={props.onCollapseFolderSubtree}>
          <ListCollapse />
          {t('auto.components.right.sidebar.FileExplorerRow.d6a25618aa', 'Collapse Folder')}
        </ContextMenuItem>
      )}
      {shouldShowFindInFolderAction(node) && (
        <ContextMenuItem onSelect={props.onFindInFolder}>
          <Search />
          {t('auto.components.right.sidebar.FileExplorerRow.0df0e5abac', 'Find in Folder')}
          {findInFolderShortcutLabel !== 'Unassigned' ? (
            <ContextMenuShortcut>{findInFolderShortcutLabel}</ContextMenuShortcut>
          ) : null}
        </ContextMenuItem>
      )}
      <OpenInContextSubmenu path={node.path} workspaceId={activeWorktreeId} owner={revealOwner} />
      <ContextMenuItem
        disabled={revealBlocked}
        onSelect={() => void revealInFileManager(node.path, revealOwner)}
      >
        <ExternalLink />
        {getRevealInFileManagerLabel(t)}
        {revealBlocked ? <LocalOnlyMenuHint /> : null}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={writesBlocked} onSelect={() => onStartRename(node)}>
        <Pencil />
        {t('auto.components.right.sidebar.FileExplorerRow.fc747429bf', 'Rename')}
        <ContextMenuShortcut>
          {isMac ? '↩' : t('auto.components.right.sidebar.FileExplorerRow.a06551beee', 'Enter')}
        </ContextMenuShortcut>
      </ContextMenuItem>
      {onMoveToFolder && (
        <ContextMenuItem disabled={writesBlocked} onSelect={onMoveToFolder}>
          <FolderInput />
          {t('explorerMove.action', 'Move to Folder…')}
          {moveShortcutLabel && <ContextMenuShortcut>{moveShortcutLabel}</ContextMenuShortcut>}
        </ContextMenuItem>
      )}
      {onRequestSafeDelete && selectionSize === 1 && canCheckFileDeleteUsages(node) && (
        <ContextMenuItem disabled={writesBlocked} onSelect={onRequestSafeDelete}>
          <ShieldCheck />
          {t('ideSafeDelete.action', 'Safe Delete…')}
        </ContextMenuItem>
      )}
      <ContextMenuItem
        variant="destructive"
        disabled={writesBlocked}
        onSelect={props.onRequestDelete}
      >
        <Trash2 />
        {t('auto.components.right.sidebar.FileExplorerRow.addc01145f', 'Delete')}
        <ContextMenuShortcut>{props.deleteShortcutLabel}</ContextMenuShortcut>
      </ContextMenuItem>
    </ContextMenuContent>
  )
}

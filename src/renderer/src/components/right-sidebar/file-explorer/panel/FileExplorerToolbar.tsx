import React from 'react'
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  EllipsisVertical,
  ListCollapse,
  Loader2,
  LocateFixed,
  RefreshCw
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TextTooltip } from '@/components/ui/tooltip'
import { WorktreeOpenInMenuItems } from '@/components/sidebar/workspace-actions/open/WorktreeOpenInMenu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useAppStore } from '@/store/index'
import { selectedBookmarkWorkspace } from '@/lib/editor/bookmarks/editor-bookmark-workspace'
import { showEditorBookmarks } from '@/lib/editor/bookmarks/editor-bookmark-navigation'
import { FileExplorerSortMenu } from './FileExplorerSortMenu'
import {
  currentWorkspaceEditHistoryScope,
  runWorkspaceEditHistoryAction,
  useWorkspaceEditHistoryActions
} from '@/components/editor/code-intelligence/workspace-edit-history-actions'

type FileExplorerToolbarProps = {
  repoName: string
  projectMenu: React.ReactNode
  closeButton?: React.ReactNode
  onExpand?: () => void
  worktreePath: string
  connectionId?: string | null
  runtimeEnvironmentId?: string | null
  ownerUnresolved?: boolean
  workspaceId?: string | null
  activeEditorFilePath: string | null
  refresh: {
    isRefreshing: boolean
    showRefreshSpinner: boolean
    handleRefresh: () => void
  }
  canRefresh: boolean
  canCollapseAll: boolean
  onCollapseAll: () => void
  showGitIgnoredFilesToggle: boolean
  showGitIgnoredFiles: boolean
  onToggleGitIgnoredFiles: () => void
  showDotfiles: boolean
  onToggleDotfiles: () => void
}

export function FileExplorerEmpty({
  closeButton,
  searching
}: {
  closeButton?: React.ReactNode
  searching: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {closeButton && (
        <div className="flex h-(--workspace-tab-row-height) shrink-0 items-center justify-between pl-3">
          {t('auto.components.right.sidebar.AiVaultPanelControls.project', 'Project')}
          {closeButton}
        </div>
      )}
      <div className="flex flex-1 items-center justify-center px-4 text-center text-[11px] text-muted-foreground">
        {searching
          ? t('auto.components.right.sidebar.Search.98c8435e36', 'Select a workspace to search')
          : t(
              'auto.components.right.sidebar.FileExplorer.79b1537dd3',
              'Select a workspace to browse files'
            )}
      </div>
    </>
  )
}

function formatOpenInAppLabel(appName: string): string {
  return translate(
    'auto.components.right.sidebar.FileExplorerToolbar.openInApp',
    'Open in {{app}}',
    {
      app: appName
    }
  )
}

export function FileExplorerToolbar({
  repoName,
  projectMenu,
  closeButton,
  onExpand,
  worktreePath,
  connectionId,
  runtimeEnvironmentId,
  ownerUnresolved,
  workspaceId,
  activeEditorFilePath,
  refresh,
  canRefresh,
  canCollapseAll,
  onCollapseAll,
  showGitIgnoredFilesToggle,
  showGitIgnoredFiles,
  onToggleGitIgnoredFiles,
  showDotfiles,
  onToggleDotfiles
}: FileExplorerToolbarProps): React.JSX.Element {
  const t = useTranslate()
  const toggleDotfilesShortcut = useOptionalShortcutLabel('fileExplorer.toggleDotfiles')
  const revealInExplorer = useAppStore((s) => s.revealInExplorer)
  const followActiveFile = useAppStore((s) => s.settings?.fileExplorerFollowActiveFile ?? true)
  const compactFolders = useAppStore((s) => s.settings?.fileExplorerCompactFolders ?? false)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const historyScope =
    ownerUnresolved || connectionId
      ? null
      : currentWorkspaceEditHistoryScope(workspaceId, worktreePath, runtimeEnvironmentId)
  const { hasUndo, hasRedo } = useWorkspaceEditHistoryActions(historyScope)
  const selectOpenedFileLabel = t('fileExplorer.selectOpenedFile', 'Select Opened File')
  const collapseLabel = t(
    'auto.components.right.sidebar.FileExplorerToolbar.6026b16950',
    'Collapse All'
  )
  const expandLabel = t('fileExplorer.expandSubfolders', 'Expand Subfolders')
  const refreshLabel = t(
    'auto.components.right.sidebar.FileExplorerToolbar.d95e30fe28',
    'Refresh Explorer'
  )
  const moreLabel = t(
    'auto.components.right.sidebar.FileExplorerToolbar.31b4c3195d',
    'More Explorer Actions'
  )
  const size = projectMenu ? 'icon-toolbar' : 'icon-xs'
  return (
    <div
      className={
        projectMenu
          ? 'flex h-(--workspace-tab-row-height) shrink-0 items-center px-1'
          : 'flex h-8 min-h-8 items-center gap-2 border-b border-border px-2'
      }
      data-ignore-file-explorer-keys="true"
    >
      {projectMenu ? (
        <div className="flex min-w-0 flex-1">{projectMenu}</div>
      ) : (
        <TextTooltip text={repoName}>
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
            {repoName}
          </span>
        </TextTooltip>
      )}
      <TextTooltip text={selectOpenedFileLabel}>
        <Button
          type="button"
          variant="ghost-muted"
          size={size}
          aria-label={selectOpenedFileLabel}
          aria-disabled={!activeEditorFilePath || !workspaceId}
          onClick={() => {
            if (activeEditorFilePath && workspaceId) {
              revealInExplorer(workspaceId, activeEditorFilePath)
            }
          }}
        >
          <LocateFixed className={projectMenu ? 'size-4' : 'size-3.5'} />
        </Button>
      </TextTooltip>
      {projectMenu && (
        <TextTooltip text={expandLabel}>
          <Button
            variant="ghost-muted"
            size={size}
            aria-label={expandLabel}
            aria-disabled={!onExpand}
            onClick={onExpand}
          >
            <ChevronsUpDown />
          </Button>
        </TextTooltip>
      )}
      <TextTooltip text={collapseLabel}>
        <Button
          variant="ghost-muted"
          size={size}
          aria-label={collapseLabel}
          aria-disabled={!canCollapseAll}
          onClick={canCollapseAll ? onCollapseAll : undefined}
        >
          {projectMenu ? <ChevronsDownUp /> : <ListCollapse />}
        </Button>
      </TextTooltip>
      {!projectMenu && (
        <TextTooltip text={refreshLabel}>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={refreshLabel}
            aria-disabled={!canRefresh || refresh.isRefreshing}
            disabled={refresh.isRefreshing}
            onClick={canRefresh ? refresh.handleRefresh : undefined}
          >
            {refresh.showRefreshSpinner ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <RefreshCw className="size-3" />
            )}
          </Button>
        </TextTooltip>
      )}
      <DropdownMenu>
        <TextTooltip text={moreLabel}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost-muted" size={size} aria-label={moreLabel}>
              {projectMenu ? (
                refresh.showRefreshSpinner ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <EllipsisVertical />
                )
              ) : (
                <Ellipsis />
              )}
            </Button>
          </DropdownMenuTrigger>
        </TextTooltip>
        <DropdownMenuContent align="end" className="min-w-[12rem]">
          {projectMenu && (
            <DropdownMenuItem
              disabled={!canRefresh || refresh.isRefreshing}
              onSelect={refresh.handleRefresh}
            >
              <RefreshCw />
              {refreshLabel}
            </DropdownMenuItem>
          )}
          {historyScope && hasUndo && (
            <DropdownMenuItem onSelect={() => runWorkspaceEditHistoryAction(historyScope, 'undo')}>
              {t('ideFix.undoLast', 'Undo Last Workspace Edit')}
            </DropdownMenuItem>
          )}
          {historyScope && hasRedo && (
            <DropdownMenuItem onSelect={() => runWorkspaceEditHistoryAction(historyScope, 'redo')}>
              {t('ideFix.redoLast', 'Redo Workspace Edit')}
            </DropdownMenuItem>
          )}
          {workspaceId && !ownerUnresolved && (
            <DropdownMenuItem
              onSelect={() => {
                const workspace = selectedBookmarkWorkspace()
                if (workspace?.worktreeId === workspaceId) {
                  showEditorBookmarks(workspace.scope)
                }
              }}
            >
              {t('editorBookmarks.browse', 'Show Bookmarks…')}
            </DropdownMenuItem>
          )}
          <DropdownMenuCheckboxItem
            checked={followActiveFile}
            onCheckedChange={(checked) =>
              void updateSettings({ fileExplorerFollowActiveFile: checked })
            }
          >
            {t('fileExplorer.followActiveFile', 'Always Select Opened File')}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={showDotfiles} onCheckedChange={onToggleDotfiles}>
            {t('auto.components.right.sidebar.FileExplorerToolbar.78f133232c', 'Show Dotfiles')}
            {toggleDotfilesShortcut ? (
              <DropdownMenuShortcut>{toggleDotfilesShortcut}</DropdownMenuShortcut>
            ) : null}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={compactFolders}
            onCheckedChange={(checked) =>
              void updateSettings({ fileExplorerCompactFolders: checked })
            }
          >
            {t('fileExplorer.compactFolders', 'Compact Folders')}
          </DropdownMenuCheckboxItem>
          <FileExplorerSortMenu />
          {showGitIgnoredFilesToggle ? (
            <DropdownMenuCheckboxItem
              checked={showGitIgnoredFiles}
              onCheckedChange={onToggleGitIgnoredFiles}
            >
              {t(
                'auto.components.right.sidebar.FileExplorerToolbar.d238264654',
                'Show Git Ignored Files'
              )}
            </DropdownMenuCheckboxItem>
          ) : null}
          <DropdownMenuSeparator />
          <WorktreeOpenInMenuItems
            worktreePath={worktreePath}
            connectionId={connectionId}
            runtimeEnvironmentId={runtimeEnvironmentId}
            ownerUnresolved={ownerUnresolved}
            workspace={workspaceId ? { workspaceId } : null}
            formatLabel={formatOpenInAppLabel}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {closeButton}
    </div>
  )
}

import { FilePlus, Search, Sparkles, SquareTerminal, FileCode2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { TextTooltip } from '@/components/ui/tooltip'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { splitTrailingSegment } from '@/components/file-actions/file-path-cursor-tooltip'
import { useQuickOpenHistory } from '@/lib/files/search/quick-open-file-history'
import { useFileListWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { openQuickOpenFile } from '@/components/file-actions/quick-open/quick-open-file-navigation'
import { getActiveExecutionHostIdForWorktree } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { showWorkspacePanel } from '@/components/editor/workspace-panel/workspace-panel-state'
import { showAgentTasks } from '@/components/app-rail/app-rail-navigation'
import { selectWorkspaceChatDock } from '@/app-shell/sidebar-chat-dock'
import { showClientCreationActionError } from '@/lib/workspace/creation/surface-policy/client-creation-action-error'

const MAX_RECENT_FILES = 6

/** Quiet JetBrains-style empty editor stage shown when the center has no open files. */
export function EditorEmptyWorkspaceStage({
  worktreeId
}: {
  worktreeId: string
}): React.JSX.Element {
  const t = useTranslate()
  const worktreePath = useFileListWorktree(worktreeId)?.path ?? null
  const recentFiles = useQuickOpenHistory(worktreeId, worktreePath).slice(0, MAX_RECENT_FILES)
  const quickOpenCombos = useShortcutKeyComboDetails('worktree.quickOpen')
  const searchCombos = useShortcutKeyComboDetails('sidebar.search.toggle')
  const newFileCombos = useShortcutKeyComboDetails('tab.newMarkdown')
  const terminalCombos = useShortcutKeyComboDetails('tab.newTerminal')
  const agentCombos = useShortcutKeyComboDetails('tab.newAgent')

  const openQuickOpen = (): void => {
    useAppStore.getState().openModal('quick-open')
  }

  const openSearch = (): void => {
    useAppStore.getState().showRightSidebarSearch()
  }

  const openNewFile = (): void => {
    const state = useAppStore.getState()
    const targetGroupId =
      state.activeGroupIdByWorktree[worktreeId] ?? state.groupsByWorktree[worktreeId]?.[0]?.id ?? ''
    void state.openNewMarkdownInActiveWorkspace(targetGroupId).catch(showClientCreationActionError)
  }

  const openBottomTerminal = (): void => {
    const state = useAppStore.getState()
    const hostId = getActiveExecutionHostIdForWorktree(state, worktreeId)
    if (hostId) {
      showWorkspacePanel('terminal', worktreeId, hostId)
    }
  }

  const openAiSidebar = (): void => {
    const state = useAppStore.getState()
    const dock = selectWorkspaceChatDock(state, worktreeId)
    showAgentTasks(state, dock.isDocked)
  }

  const actions = [
    {
      id: 'quick-open',
      icon: FileCode2,
      label: t('workbenchLayout.findFile', 'Find file'),
      combos: quickOpenCombos,
      onSelect: openQuickOpen
    },
    {
      id: 'search-files',
      icon: Search,
      label: t('auto.components.right.sidebar.SearchQueryRow.queryLabel', 'Search files'),
      combos: searchCombos,
      onSelect: openSearch
    },
    {
      id: 'new-file',
      icon: FilePlus,
      label: t('auto.components.right.sidebar.FileExplorerBackgroundMenu.21fe46ed36', 'New File'),
      combos: newFileCombos,
      onSelect: openNewFile
    },
    {
      id: 'terminal',
      icon: SquareTerminal,
      label: t('workspacePanel.terminal', 'Terminal'),
      combos: terminalCombos,
      onSelect: openBottomTerminal
    },
    {
      id: 'ai-agents',
      icon: Sparkles,
      label: t('sidebarChat.agents', 'Agents'),
      combos: agentCombos,
      onSelect: openAiSidebar
    }
  ]

  return (
    <div
      data-editor-empty-stage=""
      className="scrollbar-sleek flex flex-1 min-h-0 flex-col items-center justify-center overflow-auto bg-background px-6 py-10"
    >
      <div className="flex w-full max-w-[360px] flex-col gap-5">
        <div className="flex flex-col gap-0.5">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={action.onSelect}
              className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <action.icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{action.label}</span>
              {action.combos[0] ? (
                <ShortcutKeyCombo
                  keys={action.combos[0].keys}
                  doubleTap={action.combos[0].doubleTap}
                  size="compact"
                  className="shrink-0"
                />
              ) : null}
            </button>
          ))}
        </div>

        {worktreePath && recentFiles.length > 0 ? (
          <div className="flex flex-col gap-1 border-t border-border pt-4">
            <span className="px-2.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('auto.components.new.workspace.projectCombobox.recentHeading', 'Recent')}
            </span>
            <div className="flex flex-col gap-0.5">
              {recentFiles.map((filePath) => {
                const { directory, filename } = splitTrailingSegment(filePath)
                return (
                  <TextTooltip key={filePath} text={filePath}>
                    <button
                      type="button"
                      onClick={() => {
                        void openQuickOpenFile(
                          filePath,
                          worktreeId,
                          worktreePath,
                          { pathQuery: filePath },
                          filePath
                        ).catch((error: unknown) =>
                          toast.error(error instanceof Error ? error.message : String(error))
                        )
                      }}
                      className="flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <FileTypeIcon filePath={filePath} className="size-4 shrink-0" />
                      <span
                        className={
                          directory ? 'min-w-0 max-w-[65%] truncate' : 'min-w-0 flex-1 truncate'
                        }
                      >
                        {filename}
                      </span>
                      {directory ? (
                        <span className="ml-auto min-w-0 truncate font-mono text-xs text-muted-foreground">
                          {directory}
                        </span>
                      ) : null}
                    </button>
                  </TextTooltip>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

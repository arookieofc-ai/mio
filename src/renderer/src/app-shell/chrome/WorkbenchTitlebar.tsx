import { ChevronDown, GitBranch, Play, Search, Sparkles } from 'lucide-react'
import { Suspense, type Ref } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { openWorkspaceEditorDialog } from '@/components/editor/workspace-editor-actions'
import { recordWorktreeBranchSwitchLanded } from '@/components/right-sidebar/source-control/branches/workspace-branch-switch-status'
import { useWorktreeGitOwnerTarget } from '@/components/right-sidebar/source-control/sync/worktree-git-owner-target'
import { branchDisplayName } from '@/components/sidebar/workspace-card/identity/worktree-branch-display'
import { activateChatRailItem } from '@/components/app-rail/app-rail-navigation'
import { selectAgentTasksAvailable, selectChatRailPanel } from '@/app-shell/sidebar-chat-dock'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { Button } from '@/components/ui/button'
import { TextTooltip } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import { getActiveExecutionHostIdForWorktree } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { useAppStore } from '@/store'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { isGitRepoKind } from '../../../../shared/repository/repo-kind'
import { tauriDragRegionProps } from './titlebar-window-drag'
import { WorkbenchProjectSwitcher } from './WorkbenchProjectSwitcher'

const WorkspaceBranchPicker = lazyWithRetry(() =>
  import('@/components/right-sidebar/source-control/branches/WorkspaceBranchPicker').then(
    (module) => ({ default: module.WorkspaceBranchPicker })
  )
)

function ProjectControls() {
  const t = useTranslate()
  const worktree = useActiveWorktree()
  const repo = useRepoById(worktree?.repoId ?? null)
  const hostId = worktree?.hostId ?? 'local'
  const remoteHostLabel = useAppStore((s) =>
    hostId !== 'local' ? selectExecutionHostDisplayLabel(s, hostId, { t }) : null
  )
  const target = useWorktreeGitOwnerTarget(worktree?.id, hostId)
  if (!worktree) {
    return null
  }
  const name = repo?.displayName || worktree.displayName || basename(worktree.path)
  const branch = repo && isGitRepoKind(repo) ? branchDisplayName(worktree.branch) : ''
  return (
    <div className="workbench-project flex min-w-0 items-center gap-1">
      <WorkbenchProjectSwitcher
        worktree={worktree}
        repo={repo}
        name={name}
        remoteHostLabel={remoteHostLabel}
      />
      {branch && repo && target ? (
        <Suspense fallback={null}>
          <WorkspaceBranchPicker
            key={JSON.stringify([worktree.id, hostId])}
            worktreeId={worktree.id}
            worktreePath={worktree.path}
            hostId={hostId}
            repoId={repo.id}
            target={target}
            branch={branch}
            refreshOnOpen
            onLanded={() => recordWorktreeBranchSwitchLanded(worktree.id, hostId, worktree.path)}
            trigger={
              <span className="workbench-branch flex min-w-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-w-0 shrink justify-start"
                  aria-label={t('sourceControl.branchPicker.switch', 'Switch branch: {{branch}}', {
                    branch
                  })}
                >
                  <GitBranch className="size-3.5 text-muted-foreground" />
                  <span className="truncate">{branch}</span>
                  <ChevronDown className="size-3 text-muted-foreground" />
                </Button>
              </span>
            }
          />
        </Suspense>
      ) : null}
    </div>
  )
}

function WorkspaceRunButton() {
  const t = useTranslate()
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const hostId = useAppStore(
    (s) => s.activeWorktreeId && getActiveExecutionHostIdForWorktree(s, s.activeWorktreeId)
  )
  if (!worktreeId || !hostId) {
    return null
  }
  const run = t('projectRun.title', 'Run and Test')
  return (
    <TextTooltip text={run}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={run}
        onClick={() => openWorkspaceEditorDialog('project-run', worktreeId, hostId)}
      >
        <Play />
      </Button>
    </TextTooltip>
  )
}

function WorkspaceAiSidebarButton() {
  const t = useTranslate()
  const available = useAppStore(selectAgentTasksAvailable)
  const open = useAppStore(selectChatRailPanel)
  if (!available) {
    return null
  }
  const label = t('sidebarChat.agents', 'Agents')
  return (
    <TextTooltip text={label}>
      <Button
        type="button"
        variant={open ? 'secondary' : 'ghost'}
        size="icon-sm"
        aria-label={label}
        aria-pressed={open}
        onClick={() => activateChatRailItem(useAppStore)}
      >
        <Sparkles />
      </Button>
    </TextTooltip>
  )
}

export function WorkbenchTitlebar({
  workspace,
  canDragWindow = false,
  launchRef
}: {
  workspace: boolean
  canDragWindow?: boolean
  launchRef: Ref<HTMLDivElement>
}) {
  const t = useTranslate()
  const search = workspace
    ? t('workbenchLayout.findFile', 'Find file')
    : t('workbenchLayout.switchWorkspace', 'Switch workspace')
  return (
    <>
      {workspace && <ProjectControls />}
      <div className="min-w-4 flex-1 self-stretch" {...tauriDragRegionProps(canDragWindow)} />
      <div className="workbench-actions flex shrink-0 items-center gap-1">
        {workspace && (
          <>
            <div ref={launchRef} className="workbench-launch empty:hidden" />
            <div className="workbench-run">
              <WorkspaceRunButton />
            </div>
          </>
        )}
        <TextTooltip text={search}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={search}
            onClick={() =>
              useAppStore.getState().openModal(workspace ? 'quick-open' : 'worktree-palette')
            }
          >
            <Search />
          </Button>
        </TextTooltip>
        {workspace && <WorkspaceAiSidebarButton />}
      </div>
    </>
  )
}

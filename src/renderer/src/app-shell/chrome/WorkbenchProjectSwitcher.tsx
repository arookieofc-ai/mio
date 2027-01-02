import { useMemo, useState } from 'react'
import { Check, ChevronDown, Folder, FolderPlus, GitBranch, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TextTooltip } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import {
  activateAndRevealFolderWorkspace,
  activateAndRevealWorktree
} from '@/lib/workspace/activation/worktree-activation'
import { openWorkspaceCreationComposerWithTourHandoff } from '@/components/contextual-tours/workspace-creation-tour-handoff'
import { branchDisplayName } from '@/components/sidebar/workspace-card/identity/worktree-branch-display'
import { selectWorktreeAgentActivitySummary } from '@/components/sidebar/workspace-card/activity/worktree-agent-activity-summary'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStore } from '@/store'
import { useRepos } from '@/store/repos/use-repository-catalog'
import {
  useAllWorktrees,
  useWorktreesForRepo
} from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'

function WorktreeActivityDot({ worktreeId }: { worktreeId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const working = useAppStore(
    (s) => selectWorktreeAgentActivitySummary(s, worktreeId).hasLiveWorking
  )
  if (!working) {
    return null
  }
  return (
    <span
      className="size-1.5 shrink-0 rounded-full bg-agent-working"
      title={t('workspace.activity.working', 'Working')}
      aria-label={t('workspace.activity.working', 'Working')}
    />
  )
}

function ProjectSwitcherBody({
  activeWorktree,
  activeRepo,
  onClose
}: {
  activeWorktree: Worktree
  activeRepo: Repo | null
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const repos = useRepos()
  const currentRepoWorktrees = useWorktreesForRepo(activeRepo?.id ?? null)
  const allWorktrees = useAllWorktrees()
  const folderWorkspaces = useAppStore(selectFolderWorkspaces)
  const projectGroups = useAppStore((s) => s.projectGroups)
  const activeWorkspaceKey = useAppStore((s) => s.activeWorkspaceKey)
  const activeFolderId = activeWorkspaceKey?.startsWith('folder:')
    ? activeWorkspaceKey.slice('folder:'.length)
    : null

  const otherRepos = useMemo(() => {
    const primaryByRepoId = new Map<string, Worktree>()
    for (const worktree of allWorktrees) {
      const existing = primaryByRepoId.get(worktree.repoId)
      if (!existing || worktree.isMainWorktree) {
        primaryByRepoId.set(worktree.repoId, worktree)
      }
    }
    return repos
      .filter((repo) => repo.id !== activeRepo?.id)
      .map((repo) => ({ repo, targetWorktree: primaryByRepoId.get(repo.id) ?? null }))
      .filter(
        (entry): entry is { repo: Repo; targetWorktree: Worktree } => entry.targetWorktree !== null
      )
  }, [activeRepo?.id, allWorktrees, repos])

  const selectWorktree = (worktree: Worktree): void => {
    onClose()
    activateAndRevealWorktree(worktree.id, {
      navigationIntent: 'user-open',
      executionHostId: worktree.hostId,
      clearSidebarFilters: false
    })
  }

  const selectFolder = (folderId: string): void => {
    onClose()
    activateAndRevealFolderWorkspace(folderId, { navigationIntent: 'user-open' })
  }

  return (
    <Command>
      <CommandInput
        placeholder={t('keybindings.title.worktreePalette', 'Search everything')}
        autoFocus
      />
      <CommandList className="max-h-[360px]">
        <CommandEmpty>
          {t('components.tabGroup.splitPaneLanding.noMatches', 'No matches')}
        </CommandEmpty>

        {activeRepo && currentRepoWorktrees.length > 0 ? (
          <CommandGroup heading={t('auto.components.sidebar.WorktreeList.bfbedc547b', 'Worktrees')}>
            {currentRepoWorktrees.map((entry) => {
              const branch = branchDisplayName(entry.branch)
              const label = entry.displayName || branch || basename(entry.path)
              const isCurrent = entry.id === activeWorktree.id && !activeFolderId
              const hostLabel =
                entry.hostId && entry.hostId !== 'local'
                  ? selectExecutionHostDisplayLabel(useAppStore.getState(), entry.hostId, { t })
                  : null
              return (
                <CommandItem
                  key={`${entry.hostId ?? 'local'}:${entry.id}`}
                  value={`worktree ${label} ${branch} ${entry.path}`}
                  selection="palette"
                  onSelect={() => selectWorktree(entry)}
                >
                  <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <WorktreeActivityDot worktreeId={entry.id} />
                  {hostLabel ? (
                    <span className="shrink-0 text-3xs text-muted-foreground">{hostLabel}</span>
                  ) : null}
                  {isCurrent ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}

        {otherRepos.length > 0 ? (
          <CommandGroup heading={t('dashboard.sidebar.projects', 'Projects')}>
            {otherRepos.map(({ repo, targetWorktree }) => {
              const name = repo.displayName || basename(repo.path)
              const hostLabel =
                targetWorktree.hostId && targetWorktree.hostId !== 'local'
                  ? selectExecutionHostDisplayLabel(useAppStore.getState(), targetWorktree.hostId, {
                      t
                    })
                  : null
              return (
                <CommandItem
                  key={repo.id}
                  value={`project ${name} ${repo.path}`}
                  selection="palette"
                  onSelect={() => selectWorktree(targetWorktree)}
                >
                  <span className="workbench-project-mark shrink-0" aria-hidden>
                    {Array.from(name)[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {hostLabel ? (
                    <span className="shrink-0 text-3xs text-muted-foreground">{hostLabel}</span>
                  ) : null}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}

        {folderWorkspaces.length > 0 ? (
          <CommandGroup
            heading={t('auto.components.new.workspace.projectCombobox.foldersHeading', 'Folders')}
          >
            {folderWorkspaces.map((folder) => {
              const isCurrent = folder.id === activeFolderId
              const folderHostId = getFolderWorkspaceHostId(folder, projectGroups)
              const hostLabel =
                folderHostId && folderHostId !== 'local'
                  ? selectExecutionHostDisplayLabel(useAppStore.getState(), folderHostId, { t })
                  : null
              return (
                <CommandItem
                  key={folder.id}
                  value={`folder ${folder.name} ${folder.folderPath}`}
                  selection="palette"
                  onSelect={() => selectFolder(folder.id)}
                >
                  <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                  {hostLabel ? (
                    <span className="shrink-0 text-3xs text-muted-foreground">{hostLabel}</span>
                  ) : null}
                  {isCurrent ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}

        <CommandSeparator />
        <CommandGroup>
          <CommandItem
            value="action create-worktree"
            selection="palette"
            onSelect={() => {
              onClose()
              openWorkspaceCreationComposerWithTourHandoff()
            }}
          >
            <Plus className="size-3.5 text-muted-foreground" />
            <span>{t('keybindings.title.workspaceCreate', 'Create worktree')}</span>
          </CommandItem>
          <CommandItem
            value="action add-project"
            selection="palette"
            onSelect={() => {
              onClose()
              useAppStore.getState().openModal('add-repo')
            }}
          >
            <FolderPlus className="size-3.5 text-muted-foreground" />
            <span>{t('auto.components.sidebar.SidebarHeader.addProject', 'Add project')}</span>
          </CommandItem>
          <CommandItem
            value="action search-everything"
            selection="palette"
            onSelect={() => {
              onClose()
              useAppStore.getState().openModal('worktree-palette')
            }}
          >
            <Search className="size-3.5 text-muted-foreground" />
            <span>{t('keybindings.title.worktreePalette', 'Search everything')}</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

/** JetBrains-style anchored project and worktree switcher popover in the workbench titlebar. */
export function WorkbenchProjectSwitcher({
  worktree,
  repo,
  name,
  remoteHostLabel
}: {
  worktree: Worktree
  repo: Repo | null
  name: string
  remoteHostLabel: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const switchLabel = t('workbenchLayout.switchWorkspace', 'Switch workspace')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <TextTooltip text={open ? undefined : switchLabel}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-w-0 shrink justify-start"
            aria-label={switchLabel}
          >
            <span className="workbench-project-mark" aria-hidden>
              {Array.from(name)[0]?.toUpperCase()}
            </span>
            <span className="truncate">{name}</span>
            {remoteHostLabel ? (
              <span className="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
                {remoteHostLabel}
              </span>
            ) : null}
            <ChevronDown className="size-3 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
      </TextTooltip>
      <PopoverContent align="start" sideOffset={6} tone="menu" className="w-80">
        {open ? (
          <ProjectSwitcherBody
            activeWorktree={worktree}
            activeRepo={repo}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

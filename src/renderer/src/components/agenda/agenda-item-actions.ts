import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { getTaskPageRepoSourceContext } from '@/lib/work-items/task-repo-source-context'
import { findGithubWorkItemWorkspaceAttachment } from '@/lib/work-items/github/github-work-item-workspace-attachment'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import {
  getGitHubWorkItemWorkspaceSeed,
  getGitLabWorkItemWorkspaceSeed
} from '@/components/task-page/task-page-source-context'
import { useAppStore } from '@/store/index'
import type { LinkedWorkItemSummary } from '@/lib/workspace/creation/new-workspace'
import type { AgendaItem } from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { markAgendaGitHubNotificationDone } from './sync/agenda-github-sync'
import { markAgendaGitLabTodoDone } from './sync/agenda-gitlab-sync'
import {
  deleteLocalTodo,
  restoreLocalTodo,
  setLocalTodoCompleted,
  toggleLocalTodoCompleted
} from './storage/agenda-local-todo-store'

export function openAgendaItemInBrowser(
  item: AgendaItem,
  event?: React.MouseEvent | MouseEvent
): void {
  const url = item.url ?? item.secondaryUrl
  if (!url) {
    return
  }
  openAppHttpLink(url, { event })
}

export function openAgendaItemInWorkspace(item: AgendaItem, repos: readonly Repo[]): void {
  const state = useAppStore.getState()

  if (item.meta.provider === 'github' && item.meta.workItem) {
    const workItem = item.meta.workItem
    const attached = findGithubWorkItemWorkspaceAttachment(
      state.allWorktrees(),
      workItem.repoId,
      workItem.type,
      workItem.number,
      workItem.url
    )
    if (attached) {
      activateAndRevealWorktree(attached.id, { navigationIntent: 'user-open' })
      return
    }
    const repo = repos.find((r) => r.id === workItem.repoId)
    const linkedWorkItem: LinkedWorkItemSummary = {
      provider: 'github',
      type: workItem.type,
      number: workItem.number,
      title: workItem.title,
      url: workItem.url,
      repoId: workItem.repoId
    }
    state.openModal('new-workspace-composer', {
      linkedWorkItem,
      initialGitHubWorkItem: workItem,
      taskSourceContext: getTaskPageRepoSourceContext(repo, 'github'),
      prefilledName: getGitHubWorkItemWorkspaceSeed(workItem),
      initialRepoId: workItem.repoId,
      enableIssueAutomation: workItem.type === 'issue',
      telemetrySource: 'sidebar'
    })
    return
  }

  if (item.meta.provider === 'gitlab' && item.meta.workItem) {
    const workItem = item.meta.workItem
    const repo = repos.find((r) => r.id === workItem.repoId)
    const linkedWorkItem: LinkedWorkItemSummary = {
      provider: 'gitlab',
      type: workItem.type,
      number: workItem.number,
      title: workItem.title,
      url: workItem.url,
      repoId: workItem.repoId
    }
    state.openModal('new-workspace-composer', {
      linkedWorkItem,
      taskSourceContext: getTaskPageRepoSourceContext(repo, 'gitlab', workItem.projectRef),
      prefilledName: getGitLabWorkItemWorkspaceSeed(workItem),
      initialRepoId: workItem.repoId,
      telemetrySource: 'sidebar'
    })
    return
  }

  // Fallback for local todos, calendar prep, or notifications without a work item payload.
  const cleanSeed = item.title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

  state.openModal('new-workspace-composer', {
    prefilledName: cleanSeed || undefined,
    telemetrySource: 'sidebar'
  })
}

export function openAgendaItemInTasks(item: AgendaItem, repos: readonly Repo[]): void {
  const state = useAppStore.getState()
  if (item.meta.provider === 'github' && item.meta.workItem) {
    const workItem = item.meta.workItem
    const repo = repos.find((r) => r.id === workItem.repoId)
    state.openTaskPage({
      taskSource: 'github',
      preselectedRepoId: workItem.repoId,
      returnToView: 'agenda',
      openGitHubWorkItem: workItem,
      openGitHubSourceContext: getTaskPageRepoSourceContext(repo, 'github')
    })
    return
  }
  if (item.meta.provider === 'gitlab' && item.meta.workItem) {
    const workItem = item.meta.workItem
    const repo = repos.find((r) => r.id === workItem.repoId)
    state.openTaskPage({
      taskSource: 'gitlab',
      preselectedRepoId: workItem.repoId,
      returnToView: 'agenda',
      openGitLabWorkItem: workItem,
      openGitLabSourceContext: getTaskPageRepoSourceContext(repo, 'gitlab', workItem.projectRef)
    })
    return
  }
  if (item.source === 'github' || item.source === 'gitlab') {
    state.openTaskPage({
      taskSource: item.source,
      gitlabView: item.meta.provider === 'gitlab' && item.meta.todo ? 'todos' : undefined
    })
  }
}

export function canCompleteAgendaItem(item: AgendaItem): boolean {
  if (item.meta.provider === 'local') {
    return true
  }
  if (item.meta.provider === 'gitlab' && item.meta.todo) {
    return true
  }
  if (item.meta.provider === 'github' && item.meta.notification) {
    return true
  }
  return false
}

export async function completeAgendaItem(options: {
  item: AgendaItem
  repos: readonly Repo[]
  onRemoteRemoved: (itemId: string, source: 'github' | 'gitlab') => void
}): Promise<boolean> {
  const { item, repos, onRemoteRemoved } = options

  if (item.meta.provider === 'local') {
    const updated = toggleLocalTodoCompleted(item.meta.localId)
    if (!updated || !updated.persisted) {
      toast.error(translate('agenda.toast.todoSaveFailed', 'Could not save this todo. Try again.'))
      return false
    }
    if (updated.todo.completed) {
      toast.success(translate('agenda.toast.todoCompleted', 'Todo completed'), {
        action: {
          label: translate('agenda.action.undo', 'Undo'),
          onClick: () => {
            const undone = setLocalTodoCompleted(updated.todo.id, false, updated.todo)
            if (!undone?.persisted) {
              if (!undone) {
                return
              }
              toast.error(
                translate('agenda.toast.todoSaveFailed', 'Could not save this todo. Try again.')
              )
            }
          }
        }
      })
    }
    return true
  }

  if (item.meta.provider === 'gitlab' && item.meta.todo) {
    const todoRepoId = item.meta.todoRepoId
    const repo = repos.find((r) => r.id === todoRepoId) ?? repos[0]
    if (!repo) {
      toast.error(
        translate('agenda.toast.gitlabDoneFailed', 'Failed to mark GitLab to-do as done.')
      )
      return false
    }
    const result = await markAgendaGitLabTodoDone(repo, item.meta.todo.id)
    if (!result.ok) {
      toast.error(result.error)
      return false
    }
    onRemoteRemoved(item.id, 'gitlab')
    toast.success(translate('agenda.toast.gitlabDone', 'GitLab to-do marked as done'))
    return true
  }

  if (item.meta.provider === 'github' && item.meta.notification) {
    const result = await markAgendaGitHubNotificationDone(item.meta.notification)
    if (!result.ok) {
      toast.error(result.error)
      return false
    }
    onRemoteRemoved(item.id, 'github')
    toast.success(translate('agenda.toast.githubDone', 'GitHub notification marked as done'))
    return true
  }

  return false
}

export function removeLocalAgendaTodo(localId: string): boolean {
  const removed = deleteLocalTodo(localId)
  if (!removed) {
    return false
  }
  if (!removed.persisted) {
    toast.error(translate('agenda.toast.todoSaveFailed', 'Could not save this todo. Try again.'))
    return false
  }
  toast.success(translate('agenda.toast.todoDeleted', 'Todo deleted'), {
    action: {
      label: translate('agenda.action.undo', 'Undo'),
      onClick: () => {
        if (!restoreLocalTodo(removed.todo)) {
          toast.error(
            translate('agenda.toast.todoSaveFailed', 'Could not save this todo. Try again.')
          )
        }
      }
    }
  })
  return true
}

import { mapSettledWithConcurrency } from '../../../../../shared/concurrency/map-with-concurrency'
import { normalizeMilestoneDueDate } from '../../../../../shared/agenda/agenda-dates'
import type { AgendaItem, AgendaSourceStatus } from '../../../../../shared/agenda/agenda-types'
import type { GitLabTodo, GitLabWorkItem } from '../../../../../shared/gitlab/gitlab-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { getTaskEligibleRepos } from '../../../../../shared/work-items/task-repo-selection'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { getTaskPageRepoSourceContext } from '@/lib/work-items/task-repo-source-context'
import {
  gitLabApiFor,
  type GitLabCapabilityChecks
} from '@/runtime/repository-gitlab/gitlab-owner-api'
import type { GitLabDialogRepoSelector } from '@/components/gitlab-item-dialog/gitlab-item-dialog-types'

const MAX_GITLAB_REPOS = 6
const GITLAB_SYNC_CONCURRENCY = 3

function repoSelector(repo: Repo): GitLabDialogRepoSelector {
  return {
    repoPath: repo.path,
    repoId: repo.id,
    sourceContext: getTaskPageRepoSourceContext(repo, 'gitlab'),
    repoOwnerExecutionHostId: getRepoExecutionHostId(repo)
  }
}

function todoToAgendaItem(todo: GitLabTodo, primaryRepoId: string): AgendaItem {
  const numberSuffix = todo.targetIid !== null ? ` !${todo.targetIid}` : ''
  const projectLabel = todo.projectPath || 'GitLab'
  const isReview = todo.actionName === 'review_requested' || todo.actionName === 'approval_required'
  return {
    id: `gl-todo:${todo.id}`,
    source: 'gitlab',
    kind: isReview ? 'review' : 'todo',
    title: todo.targetTitle,
    subtitle: `${projectLabel}${numberSuffix}`,
    url: todo.targetUrl,
    updatedAt: todo.updatedAt,
    urgent: true,
    dedupeKey: todo.targetUrl,
    meta: {
      provider: 'gitlab',
      repoId: primaryRepoId,
      todoRepoId: primaryRepoId,
      projectLabel,
      number: todo.targetIid,
      actionName: todo.actionName,
      todo
    }
  }
}

function workItemToAgendaItem(
  repo: Repo,
  item: GitLabWorkItem,
  kind: 'review' | 'mr' | 'issue',
  urgent: boolean
): AgendaItem {
  const projectLabel =
    item.projectRef?.path || repo.displayName || repo.path.split(/[\\/]/).pop() || repo.id
  const prefix = item.type === 'mr' ? '!' : '#'
  const stamped: GitLabWorkItem = { ...item, repoId: repo.id }
  const dueAt = normalizeMilestoneDueDate(item.dueDate ?? item.milestone?.dueOn)
  return {
    id: `gl:${repo.id}:${item.type}:${item.number}`,
    source: 'gitlab',
    kind,
    title: item.title,
    subtitle: `${projectLabel} ${prefix}${item.number}`,
    url: item.url,
    dueAt,
    ...(item.milestone ? { milestone: item.milestone } : {}),
    updatedAt: item.updatedAt,
    urgent,
    dedupeKey: item.url,
    meta: {
      provider: 'gitlab',
      repoId: repo.id,
      projectLabel,
      number: item.number,
      workItem: stamped
    }
  }
}

export async function syncAgendaGitLab(options: {
  repos: readonly Repo[]
  glabInstalled: boolean
}): Promise<{ items: AgendaItem[]; status: AgendaSourceStatus }> {
  const now = Date.now()
  if (!options.glabInstalled) {
    return {
      items: [],
      status: {
        source: 'gitlab',
        status: 'unconfigured',
        itemCount: 0,
        lastSyncedAt: now,
        detail: 'Install and sign in to GitLab CLI (glab) to sync GitLab todos and MRs.'
      }
    }
  }

  const eligibleRepos = getTaskEligibleRepos(options.repos).slice(0, MAX_GITLAB_REPOS)
  if (eligibleRepos.length === 0) {
    return {
      items: [],
      status: {
        source: 'gitlab',
        status: 'unconfigured',
        itemCount: 0,
        lastSyncedAt: now,
        detail: 'Add a GitLab repository to Mio to sync GitLab todos and merge requests.'
      }
    }
  }

  const items: AgendaItem[] = []
  const capabilityChecks: GitLabCapabilityChecks = new Map()
  let todosError: string | null = null
  let authFailed = false

  const primaryRepo = eligibleRepos[0]!
  const primarySelector = repoSelector(primaryRepo)

  const todosPromise = gitLabApiFor(primarySelector)
    .todos({ ...primarySelector, state: 'pending', background: true })
    .then((todos) => {
      for (const todo of todos) {
        items.push(todoToAgendaItem(todo, primaryRepo.id))
      }
    })
    .catch((err) => {
      const msg = errorMessage(err)
      if (/auth|login|token|unauthorized/i.test(msg)) {
        authFailed = true
      } else {
        todosError = msg
      }
    })

  const repoItemsPromise = mapSettledWithConcurrency(
    eligibleRepos,
    GITLAB_SYNC_CONCURRENCY,
    async (repo) => {
      const selector = repoSelector(repo)
      const api = gitLabApiFor(selector, { capabilityChecks })
      const [issuesRes, reviewMrsRes, authoredMrsRes] = await Promise.all([
        api.listIssues({ ...selector, state: 'opened', assignee: '@me', limit: 20 }),
        api.listMRs({ ...selector, state: 'opened', involvement: 'reviewing', perPage: 20 }),
        api.listMRs({ ...selector, state: 'opened', involvement: 'authored', perPage: 20 })
      ])

      if (issuesRes.error?.type !== 'not_found') {
        for (const issue of issuesRes.items) {
          items.push(workItemToAgendaItem(repo, issue, 'issue', false))
        }
      }
      if (reviewMrsRes.error?.type !== 'not_found') {
        for (const mr of reviewMrsRes.items) {
          items.push(workItemToAgendaItem(repo, mr, 'review', true))
        }
      }
      if (authoredMrsRes.error?.type !== 'not_found') {
        for (const mr of authoredMrsRes.items) {
          items.push(workItemToAgendaItem(repo, mr, 'mr', false))
        }
      }
    }
  )

  await Promise.all([todosPromise, repoItemsPromise])

  if (authFailed && items.length === 0) {
    return {
      items: [],
      status: {
        source: 'gitlab',
        status: 'unconfigured',
        itemCount: 0,
        lastSyncedAt: Date.now(),
        detail: 'Run `glab auth login` to connect GitLab.'
      }
    }
  }

  return {
    items,
    status: {
      source: 'gitlab',
      status: todosError && items.length === 0 ? 'error' : 'ready',
      itemCount: items.length,
      lastSyncedAt: Date.now(),
      error: todosError
    }
  }
}

export async function markAgendaGitLabTodoDone(
  repo: Repo,
  todoId: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const selector = repoSelector(repo)
    const result = await gitLabApiFor(selector).markTodoAsDone({ ...selector, todoId })
    if (result.ok) {
      return { ok: true }
    }
    return { ok: false, error: result.error }
  } catch (err) {
    return { ok: false, error: errorMessage(err) }
  }
}

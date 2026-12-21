import { mapSettledWithConcurrency } from '../../../../../shared/concurrency/map-with-concurrency'
import { normalizeMilestoneDueDate } from '../../../../../shared/agenda/agenda-dates'
import type { AgendaItem, AgendaSourceStatus } from '../../../../../shared/agenda/agenda-types'
import type { GitHubNotification } from '../../../../../shared/github/notifications/notification-types'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { getTaskEligibleRepos } from '../../../../../shared/work-items/task-repo-selection'
import { getTaskPageRepoSourceContext } from '@/lib/work-items/task-repo-source-context'
import { useAppStore } from '@/store/index'
import {
  getGitHubWorkItemRequestContext,
  listGitHubWorkItemsForRepo
} from '@/store/github/work-items/work-item-routing'
import { errorMessage } from '../../../../../shared/errors/error-message'

const MAX_GITHUB_REPOS = 8
const GITHUB_SYNC_CONCURRENCY = 3
const PER_QUERY_LIMIT = 20

const GITHUB_QUERIES: readonly {
  query: string
  kind: 'review' | 'issue' | 'pr'
  urgent: boolean
}[] = [
  { query: 'review-requested:@me is:pr is:open', kind: 'review', urgent: true },
  { query: 'assignee:@me is:issue is:open', kind: 'issue', urgent: false },
  { query: 'assignee:@me is:pr is:open', kind: 'pr', urgent: false },
  { query: 'author:@me is:pr is:open', kind: 'pr', urgent: false }
]

function repoDisplayLabel(repo: Repo, item: Omit<GitHubWorkItem, 'repoId'>): string {
  if (item.prRepo) {
    return `${item.prRepo.owner}/${item.prRepo.repo}`
  }
  return repo.displayName || repo.path.split(/[\\/]/).pop() || repo.id
}

function workItemToAgendaItem(
  repo: Repo,
  rawItem: Omit<GitHubWorkItem, 'repoId'>,
  kind: 'review' | 'issue' | 'pr',
  urgent: boolean
): AgendaItem {
  const workItem: GitHubWorkItem = { ...rawItem, repoId: repo.id }
  const repoLabel = repoDisplayLabel(repo, rawItem)
  const dueAt = normalizeMilestoneDueDate(rawItem.milestone?.dueOn)
  return {
    id: `gh:${repo.id}:${workItem.type}:${workItem.number}`,
    source: 'github',
    kind,
    title: workItem.title,
    subtitle: `${repoLabel} #${workItem.number}`,
    url: workItem.url,
    dueAt,
    ...(rawItem.milestone ? { milestone: rawItem.milestone } : {}),
    updatedAt: workItem.updatedAt,
    urgent,
    dedupeKey: workItem.url,
    meta: {
      provider: 'github',
      repoId: repo.id,
      repoLabel,
      number: workItem.number,
      workItem
    }
  }
}

function notificationToAgendaItem(notification: GitHubNotification): AgendaItem {
  const isReview =
    notification.reason === 'review_requested' || notification.reason === 'approval_requested'
  const numberSuffix =
    notification.subject.number !== null ? ` #${notification.subject.number}` : ''
  return {
    id: `gh-notif:${notification.id}`,
    source: 'github',
    kind: isReview ? 'review' : 'notification',
    title: notification.subject.title,
    subtitle: `${notification.repository.fullName}${numberSuffix}`,
    url: notification.subject.htmlUrl,
    updatedAt: notification.updatedAt,
    urgent: isReview || notification.unread,
    dedupeKey: notification.subject.htmlUrl,
    meta: {
      provider: 'github',
      repoLabel: notification.repository.fullName,
      number: notification.subject.number,
      reason: notification.reason,
      unread: notification.unread,
      notification
    }
  }
}

export async function syncAgendaGitHub(options: {
  repos: readonly Repo[]
  noCache?: boolean
}): Promise<{ items: AgendaItem[]; status: AgendaSourceStatus }> {
  const state = useAppStore.getState()
  const eligibleRepos = getTaskEligibleRepos(options.repos).slice(0, MAX_GITHUB_REPOS)
  const items: AgendaItem[] = []
  let notificationsError: string | null = null
  let authRequired = false
  let repoSuccessCount = 0
  let repoFailureCount = 0

  const notificationsPromise = window.api.gh
    .getNotifications({ all: false, participating: true })
    .then((result) => {
      if (result.ok) {
        for (const notif of result.notifications) {
          items.push(notificationToAgendaItem(notif))
        }
      } else if (result.error.type === 'auth_required') {
        authRequired = true
      } else if (result.error.type !== 'scope_missing') {
        notificationsError = result.error.message
      }
    })
    .catch((err) => {
      notificationsError = errorMessage(err)
    })

  const repoTasksPromise = mapSettledWithConcurrency(
    eligibleRepos,
    GITHUB_SYNC_CONCURRENCY,
    async (repo) => {
      const sourceContext = getTaskPageRepoSourceContext(repo, 'github')
      const context = getGitHubWorkItemRequestContext(
        state,
        { kind: 'local' },
        repo.id,
        repo.path,
        sourceContext
      )
      for (const spec of GITHUB_QUERIES) {
        const result = await listGitHubWorkItemsForRepo(context, {
          limit: PER_QUERY_LIMIT,
          query: spec.query,
          ...(options.noCache ? { noCache: true as const } : {}),
          wakeWslDistro: false
        })
        if (result.sources.ineligible) {
          return
        }
        repoSuccessCount += 1
        for (const rawItem of result.items) {
          items.push(workItemToAgendaItem(repo, rawItem, spec.kind, spec.urgent))
        }
      }
    }
  ).then((settled) => {
    for (const outcome of settled) {
      if (outcome.status === 'rejected') {
        repoFailureCount += 1
      }
    }
  })

  await Promise.all([notificationsPromise, repoTasksPromise])

  const now = Date.now()
  if (authRequired && items.length === 0 && repoSuccessCount === 0) {
    return {
      items: [],
      status: {
        source: 'github',
        status: 'unconfigured',
        itemCount: 0,
        lastSyncedAt: now,
        detail: 'Sign in with GitHub CLI (gh) to sync issues, PRs, and reviews.'
      }
    }
  }

  if (items.length === 0 && notificationsError && repoSuccessCount === 0) {
    return {
      items: [],
      status: {
        source: 'github',
        status: 'error',
        itemCount: 0,
        lastSyncedAt: now,
        error: notificationsError
      }
    }
  }

  return {
    items,
    status: {
      source: 'github',
      status: 'ready',
      itemCount: items.length,
      lastSyncedAt: now,
      error:
        notificationsError ??
        (repoFailureCount > 0 && repoSuccessCount === 0
          ? 'Some repositories failed to sync.'
          : null)
    }
  }
}

export async function markAgendaGitHubNotificationDone(
  notification: GitHubNotification
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const result = await window.api.gh.markNotificationDone({ threadId: notification.id })
    if (result.ok) {
      return { ok: true }
    }
    return { ok: false, error: result.error.message }
  } catch (err) {
    return { ok: false, error: errorMessage(err) }
  }
}

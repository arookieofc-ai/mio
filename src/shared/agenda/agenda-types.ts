import type { GitHubNotification } from '../github/notifications/notification-types'
import type { GitHubWorkItem } from '../github/work-items/work-item-types'
import type { GitLabTodo, GitLabWorkItem } from '../gitlab/gitlab-types'

export type AgendaSource = 'github' | 'gitlab' | 'calendar' | 'local'

export type AgendaItemKind =
  | 'issue'
  | 'pr'
  | 'mr'
  | 'review'
  | 'todo'
  | 'notification'
  | 'event'
  | 'local_task'

export type AgendaTimeBucket = 'overdue' | 'today' | 'this_week' | 'later' | 'no_date'

export type AgendaTimeRange = 'today' | 'week' | 'all'

export type AgendaMilestone = {
  title: string
  dueOn?: string | null
  url?: string
}

export type AgendaLocalPriority = 'low' | 'medium' | 'high'

export type AgendaSourceSyncStatus = 'idle' | 'syncing' | 'ready' | 'unconfigured' | 'error'

export type AgendaSourceStatus = {
  source: AgendaSource
  status: AgendaSourceSyncStatus
  itemCount: number
  lastSyncedAt: number | null
  error?: string | null
  detail?: string | null
}

export type LocalTodoRecord = {
  id: string
  title: string
  notes?: string
  /** YYYY-MM-DD local date, or ISO datetime when timed. */
  dueDate?: string | null
  priority?: AgendaLocalPriority
  completed: boolean
  completedAt?: string | null
  createdAt: string
  updatedAt: string
}

export type AgendaGitHubMeta = {
  provider: 'github'
  repoId?: string
  repoLabel: string
  number?: number | null
  reason?: string
  unread?: boolean
  workItem?: GitHubWorkItem
  notification?: GitHubNotification
}

export type AgendaGitLabMeta = {
  provider: 'gitlab'
  repoId?: string
  projectLabel: string
  number?: number | null
  actionName?: string
  workItem?: GitLabWorkItem
  todo?: GitLabTodo
  todoRepoId?: string
}

export type AgendaCalendarMeta = {
  provider: 'calendar'
  account: string
  calendarName: string
  eventRef: string
  location?: string
  meetUrl?: string
  attendeesCount: number
  recurring: boolean
  responseStatus?: 'accepted' | 'declined' | 'tentative' | 'needsAction'
}

export type AgendaLocalMeta = {
  provider: 'local'
  localId: string
  notes?: string
  priority: AgendaLocalPriority
}

export type AgendaItemMeta =
  | AgendaGitHubMeta
  | AgendaGitLabMeta
  | AgendaCalendarMeta
  | AgendaLocalMeta

export type AgendaItem = {
  id: string
  source: AgendaSource
  kind: AgendaItemKind
  title: string
  subtitle?: string
  url?: string
  secondaryUrl?: string
  /** Explicit due date (YYYY-MM-DD or ISO datetime). */
  dueAt?: string | null
  /** Milestone assigned on GitHub/GitLab, when present. */
  milestone?: AgendaMilestone
  /** Event start timestamp (RFC 3339 or YYYY-MM-DD for all-day). */
  startAt?: string | null
  /** Event end timestamp (RFC 3339 or YYYY-MM-DD for all-day). */
  endAt?: string | null
  allDay?: boolean
  updatedAt: string
  completed?: boolean
  urgent?: boolean
  /** Canonical web URL used to collapse duplicate representations of the same remote item. */
  dedupeKey?: string
  meta: AgendaItemMeta
}

export type AgendaSnoozePreset = 'later_today' | 'tomorrow' | 'next_week'

export type AgendaDayGroup = {
  dayKey: string
  isOverdue?: boolean
  isToday: boolean
  isTomorrow: boolean
  dateMs: number
  items: AgendaItem[]
}

import type { PRFilterChange } from '@/components/github/PRFilterSections'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import {
  parseTaskQuery,
  serializeTaskQuery,
  withQualifier
} from '../../../../shared/work-items/task-query'
import type { ParsedTaskQuery } from '../../../../shared/work-items/task-query'
import type { TaskViewPresetId } from '../../../../shared/ui-chrome/ui-chrome-types'

export type GitHubPRStateChip = 'open' | 'merged' | 'closed' | 'all'
export type GitHubPRWhoChip = 'everyone' | 'mine' | 'reviewing'

// Why: saved PR presets are the open-state rows of the state × who grid.
const PR_PRESET_BY_WHO: Record<GitHubPRWhoChip, TaskViewPresetId> = {
  everyone: 'prs',
  mine: 'my-prs',
  reviewing: 'review'
}

export const getGitHubPRStateChips = createLocalizedCatalog(
  (): { id: GitHubPRStateChip; label: string }[] => [
    { id: 'open', label: translate('auto.components.TaskPage.606a85c774', 'Open') },
    { id: 'merged', label: translate('auto.components.TaskPage.37a82eaaf8', 'Merged') },
    { id: 'closed', label: translate('auto.components.TaskPage.d09bf34db7', 'Closed') },
    { id: 'all', label: translate('auto.components.TaskPage.c2268a9982', 'All') }
  ]
)

export const getGitHubPRWhoChips = createLocalizedCatalog(
  (): { id: GitHubPRWhoChip; label: string }[] => [
    {
      id: 'everyone',
      label: translate('auto.components.TaskPage.gitlabInvolvementEveryone', 'Everyone')
    },
    { id: 'mine', label: translate('auto.components.TaskPage.7698af5263', 'Mine') },
    {
      id: 'reviewing',
      label: translate('auto.components.TaskPage.gitlabInvolvementReviewing', 'Reviewing')
    }
  ]
)

/** Patch the query's qualifiers, keeping every other filter and free text. */
export function patchGitHubTaskQuery(query: string, change: PRFilterChange): string {
  let next = query
  if (change.selection) {
    const { qualifier, value, selected } = change.selection
    const parsed = parseTaskQuery(next)
    const selectedKey = value.toLowerCase()
    const values = parsed[qualifier].filter((entry) => entry.toLowerCase() !== selectedKey)
    if (selected) {
      values.push(value)
    }
    parsed[qualifier] = values
    next = serializeTaskQuery(parsed)
  }
  if ('authors' in change) {
    next = withQualifier(next, 'authors', change.authors ?? [])
  }
  if ('assignee' in change) {
    next = withQualifier(next, 'assignee', change.assignee ?? null)
  }
  if ('labels' in change) {
    next = withQualifier(next, 'labels', change.labels ?? [])
  }
  if ('state' in change && change.state) {
    next = withQualifier(next, 'state', change.state)
    if (change.state !== 'open') {
      next = withQualifier(next, 'draft', null)
    }
  }
  if ('draft' in change) {
    next = withQualifier(next, 'draft', change.draft ? 'true' : 'false')
  }
  if ('reviewer' in change) {
    // Why: the two reviewer qualifiers are mutually exclusive — clear the other whenever one is set so the chip matches the query.
    const reviewer = change.reviewer ?? null
    if (reviewer === null) {
      next = withQualifier(next, 'reviewRequested', null)
      next = withQualifier(next, 'reviewedBy', null)
    } else if (reviewer.kind === 'requested') {
      next = withQualifier(next, 'reviewedBy', null)
      next = withQualifier(next, 'reviewRequested', reviewer.login)
    } else {
      next = withQualifier(next, 'reviewRequested', null)
      next = withQualifier(next, 'reviewedBy', reviewer.login)
    }
  }
  return next
}

export function deriveGitHubPRStateChip(query: ParsedTaskQuery): GitHubPRStateChip {
  // Why: a PR search with no state qualifier lists every state.
  return query.state === null ? 'all' : query.state
}

function isMe(login: string | null): boolean {
  return login?.toLowerCase() === '@me'
}

export function isOnlyMeAuthor(query: ParsedTaskQuery): boolean {
  return query.authors.length === 1 && isMe(query.authors[0])
}

/** Who means author or reviewer, independent of assignee, labels and text; other people light no chip. */
export function deriveGitHubPRWhoChip(query: ParsedTaskQuery): GitHubPRWhoChip | null {
  if (query.reviewedBy !== null) {
    return null
  }
  if (query.authors.length === 0) {
    if (query.reviewRequested === null) {
      return 'everyone'
    }
    return isMe(query.reviewRequested) ? 'reviewing' : null
  }
  return query.reviewRequested === null && isOnlyMeAuthor(query) ? 'mine' : null
}

export function gitHubPRWhoChange(who: GitHubPRWhoChip): PRFilterChange {
  if (who === 'mine') {
    return { authors: ['@me'], reviewer: null }
  }
  if (who === 'reviewing') {
    return { authors: [], reviewer: { kind: 'requested', login: '@me' } }
  }
  return { authors: [], reviewer: null }
}

export function gitHubPRWhoPreset(who: GitHubPRWhoChip): TaskViewPresetId {
  return PR_PRESET_BY_WHO[who]
}

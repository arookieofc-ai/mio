import type {
  AttentionInboxFilter,
  AttentionInboxItem,
  AttentionStatus
} from './attention-inbox-projection'

const STATUS_RANK: Record<AttentionStatus, number> = {
  'needs-you': 0,
  failed: 1,
  working: 2,
  done: 3
}

export function newestFirst(a: AttentionInboxItem, b: AttentionInboxItem): number {
  return b.timestamp - a.timestamp
}

export function sortInbox(items: AttentionInboxItem[]): AttentionInboxItem[] {
  return [...items].sort(
    (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || newestFirst(a, b)
  )
}

function inboxSearchText(item: AttentionInboxItem): string {
  return [
    item.title,
    item.preview,
    item.askSummary,
    item.repoName,
    item.worktreeName,
    item.agentType,
    item.hostLabel,
    item.paneKey
  ]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ')
    .toLowerCase()
}

export function filterAttentionInboxItems(
  items: readonly AttentionInboxItem[],
  query: string,
  status: AttentionInboxFilter
): AttentionInboxItem[] {
  const normalized = query.trim().toLowerCase()
  return items.filter(
    (item) =>
      (status === 'all' || item.status === status) &&
      (normalized.length === 0 || inboxSearchText(item).includes(normalized))
  )
}

export function countAttentionInboxStatuses(
  items: readonly AttentionInboxItem[]
): Record<AttentionStatus, number> {
  const counts: Record<AttentionStatus, number> = {
    'needs-you': 0,
    working: 0,
    failed: 0,
    done: 0
  }
  for (const item of items) {
    counts[item.status] += 1
  }
  return counts
}

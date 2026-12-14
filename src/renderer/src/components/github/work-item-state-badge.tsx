import React from 'react'
import { cn } from '@/lib/class-names'
import { getStateLabel } from '@/components/github/work-item-state-presentation'
import { getReviewStateTone } from '@/components/github/review-state-presentation'
import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'
import { useTranslate } from '@/i18n/use-translate'

/** Surfaces may treat closed issues as destructive or neutral; PR state tones stay fixed. */
export type ClosedIssueTone = 'destructive' | 'neutral'

export function getWorkItemStateTone(item: GitHubWorkItem, closedIssue: ClosedIssueTone): string {
  if (item.type === 'pr') {
    return getReviewStateTone(item.state)
  }
  const state = item.state === 'closed' ? 'closed' : 'open'
  return state === 'closed' && closedIssue === 'neutral'
    ? 'border-ring/50 bg-primary/10 text-foreground'
    : getReviewStateTone(state)
}

export function WorkItemStateBadge({
  item,
  className,
  closedIssue
}: {
  item: GitHubWorkItem
  className?: string
  closedIssue: ClosedIssueTone
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-medium',
        getWorkItemStateTone(item, closedIssue),
        className
      )}
    >
      {getStateLabel(item, t)}
    </span>
  )
}

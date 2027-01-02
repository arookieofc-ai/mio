import React from 'react'
import { Check, CircleAlert, GitMerge, Info, ListChecks, X } from 'lucide-react'
import type { GitHubPRMergeStatePresentation } from '@/components/github/github-pr-merge-state'
import { getChecksLabel } from './pr-checks-label'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  getGitHubPRMergeChip,
  resolveGitHubPRMergeState
} from '../../../../../shared/github/pull-requests/merge/pull-request-merge-state'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'

const STATUS_STYLES = {
  success: { icon: Check, color: 'bg-status-success-background text-status-success' },
  warning: { icon: CircleAlert, color: 'bg-status-warning-background text-status-warning-text' },
  danger: { icon: X, color: 'bg-destructive/10 text-destructive' },
  neutral: { icon: Info, color: 'bg-muted text-muted-foreground' }
}

export function MergeReadiness({
  item,
  presentation
}: {
  item: GitHubWorkItem
  presentation: GitHubPRMergeStatePresentation
}): React.JSX.Element {
  const t = useTranslate()
  const decision = resolveGitHubPRMergeState(item)
  const { kind, tone } = getGitHubPRMergeChip(decision.kind, item)
  const { icon: StatusIcon, color } = STATUS_STYLES[tone]
  const queueStatus = kind === 'merge_queue' || kind === 'merge_queue_auto_merge_on'
  const checksInHeadline =
    kind === 'mergeable_checks_pending' ||
    kind === 'mergeable_checks_failed' ||
    kind === 'checks_cancelled' ||
    kind === 'checks_passed'
  let label = presentation.label
  let detail = presentation.tooltip
  if (kind === 'merge_queue') {
    label = t('auto.components.PullRequestPage.mergeQueueRequired', 'Merge queue required')
  } else if (kind === 'merge_status_unavailable') {
    label = t('auto.components.PullRequestPage.mergeStatusUnavailable', 'Merge status unavailable')
    detail = ''
  } else if (kind === 'checks_cancelled') {
    label = t('auto.components.PullRequestPage.mergeChecksCancelled', 'Checks cancelled')
    detail = t(
      'auto.components.PullRequestPage.mergeChecksCancelledDetail',
      'GitHub will check merge eligibility again before merging.'
    )
  } else if (kind === 'mergeable_checks_passed') {
    detail = t('auto.components.github.pr.merge.state.cbf0113af6', 'GitHub says this PR can merge')
  }
  const showChecks = item.state === 'open' && item.checksSummary && !checksInHeadline
  const showApproval = item.state === 'open' && item.reviewDecision === 'APPROVED'
  const showQueueRequirement =
    item.state === 'open' && item.mergeQueueRequired === true && !queueStatus
  const showAutoMerge =
    item.state === 'open' && item.autoMergeEnabled === true && kind !== 'merge_queue_auto_merge_on'

  return (
    <div role="status">
      <div className="flex items-start gap-3 px-4 py-3">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', color)}>
          <StatusIcon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 self-center">
          <h2 className="text-sm font-semibold">{label}</h2>
          {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
        </div>
      </div>
      {(showChecks || showApproval || showQueueRequirement || showAutoMerge) && (
        <ul className="grid gap-2 border-t border-border px-4 py-3 text-xs">
          {showApproval && (
            <li className="flex items-center gap-2">
              <Check className="size-4 shrink-0 text-status-success" aria-hidden="true" />
              {t('auto.components.PullRequestPage.mergeReviewApproved', 'Review approved')}
            </li>
          )}
          {showChecks && (
            <li className="flex items-center gap-2">
              <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="flex flex-wrap items-baseline gap-x-2">
                {t('auto.components.PullRequestPage.mergeStatusChecks', 'Status checks')}
                <span className="text-muted-foreground">{getChecksLabel(item, t)}</span>
              </div>
            </li>
          )}
          {showQueueRequirement && (
            <li className="flex items-center gap-2">
              <GitMerge className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {t('auto.components.PullRequestPage.mergeQueueRequired', 'Merge queue required')}
            </li>
          )}
          {showAutoMerge && (
            <li className="flex items-center gap-2">
              <GitMerge className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {t('auto.components.github.pr.merge.state.autoMergeOn', 'Auto-merge on')}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

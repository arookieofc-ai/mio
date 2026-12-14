import {
  hostedGitHubBadgeLabel,
  hostedGitLabBadgeLabel
} from '../../../../src/shared/source-control/hosted-review/hosted-review-badge-label-copy'
import type {
  PRReviewDecision,
  ProviderCheckSummary
} from '../../../../src/shared/github/pull-requests/pull-request-types'
import type { Translate } from '../../i18n/mobile-i18n'
import {
  getGitHubPRMergeChip,
  resolveGitHubPRMergeState,
  type GitHubPRMergeChipKind,
  type HostedReviewMergeTone
} from '../../../../src/shared/github/pull-requests/merge/pull-request-merge-state'
import {
  resolveGitLabMRMergeState,
  type GitLabMRMergeStateKind
} from '../../../../src/shared/gitlab/gitlab-mr-merge-state'
import type { GitHubWorkItem, GitLabWorkItem } from '../mobile-tasks-provider-detail-types'
import { getProviderChecksOutcome } from '../../../../src/shared/source-control/checks/provider-check-summary'

export type MobileHostedReviewStatus = {
  checksSummary?: ProviderCheckSummary
  reviewDecision?: string | null
  reviewRequests?: readonly unknown[]
  reviewerCount?: number
}

export type HostedMergeChip = { label: string; tone: HostedReviewMergeTone }

function githubReviewDecision(value: string | null | undefined): PRReviewDecision | null {
  return value === 'APPROVED' || value === 'CHANGES_REQUESTED' || value === 'REVIEW_REQUIRED'
    ? value
    : null
}

// Desktop's task page labels; draft, unknown status and passed checks stay off the row, which already shows them.
function githubMergeChipLabel(t: Translate, kind: GitHubPRMergeChipKind): string | null {
  if (kind === 'draft' || kind === 'merge_status_unavailable' || kind === 'checks_passed') {
    return null
  }
  return hostedGitHubBadgeLabel(kind, t)
}

export function getGitHubMergeChip(t: Translate, item: GitHubWorkItem): HostedMergeChip | null {
  const input = { ...item, reviewDecision: githubReviewDecision(item.reviewDecision) }
  const chip = getGitHubPRMergeChip(resolveGitHubPRMergeState(input).kind, input)
  const label = githubMergeChipLabel(t, chip.kind)
  return label === null ? null : { label, tone: chip.tone }
}

const GITLAB_CHIP_TONES: Record<
  Exclude<GitLabMRMergeStateKind, 'unreported' | 'unreported_checks_failed' | 'draft'>,
  HostedReviewMergeTone
> = {
  merged: 'neutral',
  closed: 'danger',
  conflicts: 'danger',
  approval_required: 'warning',
  changes_requested: 'danger',
  unresolved_threads: 'warning',
  checks_must_pass: 'warning',
  checks_running: 'warning',
  mergeable_checks_pending: 'warning',
  behind: 'warning',
  checking: 'neutral',
  blocked: 'danger',
  mergeable_checks_failed: 'danger',
  mergeable: 'success'
}

function gitlabMergeChip(t: Translate, kind: GitLabMRMergeStateKind): HostedMergeChip | null {
  // List reads carry no detailed merge status, so GitLab never reported why the MR can't merge yet.
  if (kind === 'unreported' || kind === 'unreported_checks_failed' || kind === 'draft') {
    return null
  }
  return { label: hostedGitLabBadgeLabel(kind, t), tone: GITLAB_CHIP_TONES[kind] }
}

export function getGitLabMergeChip(t: Translate, item: GitLabWorkItem): HostedMergeChip | null {
  const checks = item.checksSummary?.state
  return gitlabMergeChip(
    t,
    resolveGitLabMRMergeState({
      state:
        item.state === 'merged' || item.state === 'closed' || item.state === 'draft'
          ? item.state
          : 'open',
      status: checks === undefined || checks === 'none' ? 'neutral' : checks,
      mergeable: item.mergeable
    }).kind
  )
}

export function getHostedReviewSignalTone(
  item: MobileHostedReviewStatus,
  signal: 'review' | 'checks'
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (signal === 'review') {
    if (item.reviewDecision === 'approved' || item.reviewDecision === 'APPROVED') {
      return 'success'
    }
    if (
      item.reviewDecision === 'changes_requested' ||
      item.reviewDecision === 'CHANGES_REQUESTED'
    ) {
      return 'danger'
    }
    if (
      item.reviewDecision === 'review_required' ||
      item.reviewDecision === 'REVIEW_REQUIRED' ||
      item.reviewerCount !== undefined ||
      item.reviewRequests?.length
    ) {
      return 'warning'
    }
    return 'neutral'
  }
  if (getProviderChecksOutcome(item.checksSummary) === 'success') {
    return 'success'
  }
  if (getProviderChecksOutcome(item.checksSummary) === 'failure') {
    return 'danger'
  }
  if (getProviderChecksOutcome(item.checksSummary) === 'pending') {
    return 'warning'
  }
  return 'neutral'
}

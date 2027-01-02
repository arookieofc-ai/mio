import type {
  PRReviewDecision,
  ProviderCheckSummary
} from '../../../../src/shared/github/pull-requests/pull-request-types'
import type { Translate } from '../../i18n/mobile-i18n'
import {
  getGitHubPRMergeChip,
  resolveGitHubPRMergeState,
  type HostedReviewMergeTone
} from '../../../../src/shared/github/pull-requests/merge/pull-request-merge-state'
import {
  resolveGitLabMRMergeState,
  type GitLabMRMergeStateKind
} from '../../../../src/shared/gitlab/gitlab-mr-merge-state'
import {
  hostedGitHubBadgeLabel,
  hostedGitLabBadgeLabel
} from '../../../../src/shared/source-control/hosted-review/hosted-review-badge-label-copy'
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

export function getGitHubMergeChip(t: Translate, item: GitHubWorkItem): HostedMergeChip | null {
  const input = { ...item, reviewDecision: githubReviewDecision(item.reviewDecision) }
  const { kind, tone } = getGitHubPRMergeChip(resolveGitHubPRMergeState(input).kind, input)
  if (kind === 'draft' || kind === 'merge_status_unavailable' || kind === 'checks_passed') {
    return null
  }
  return { label: hostedGitHubBadgeLabel(kind, t), tone }
}

const gitlabMergeTones: Record<
  Exclude<GitLabMRMergeStateKind, 'draft' | 'unreported' | 'unreported_checks_failed'>,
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
  behind: 'warning',
  checking: 'neutral',
  blocked: 'danger',
  mergeable_checks_failed: 'danger',
  mergeable_checks_pending: 'warning',
  mergeable: 'success'
}

export function getGitLabMergeChip(t: Translate, item: GitLabWorkItem): HostedMergeChip | null {
  const checks = item.checksSummary?.state
  const { kind } = resolveGitLabMRMergeState({
    state:
      item.state === 'merged' || item.state === 'closed' || item.state === 'draft'
        ? item.state
        : 'open',
    status: checks === undefined || checks === 'none' ? 'neutral' : checks,
    mergeable: item.mergeable
  })
  // List reads carry no detailed merge status, so the reason is unknown.
  if (kind === 'draft' || kind === 'unreported' || kind === 'unreported_checks_failed') {
    return null
  }
  return { label: hostedGitLabBadgeLabel(kind, t), tone: gitlabMergeTones[kind] }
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

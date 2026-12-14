import type { GitHubPRRefreshSkippedReason } from '../../../../../../shared/github/pull-requests/refresh/pull-request-refresh-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getGitHubUnavailableEmptyStateCopy } from '../../hosted-review/provider-actions/github-refresh-error-copy'
import {
  autoRetrySchedule,
  capitalizeReviewLabel,
  isHardRefreshError,
  isRateLimitRefresh,
  type ChecksPanelRecoveryAction,
  type ChecksPanelReviewState,
  type ChecksPanelReviewStateInput
} from '../review-state/checks-panel-review-state-model'
import { checksPanelReviewCopy, type ChecksPanelReviewCopy } from './checks-panel-keyed-copy'

/** Append current concurrent lookup failures or positive-unresolved evidence below blocker/no-review copy. */
export function concurrentLookupDetail(
  input: ChecksPanelReviewStateInput,
  t: Translate = translate
): string | undefined {
  const { reviewLabel, providerName, refresh } = input
  if (input.reviewLookup === 'positive_unresolved') {
    return t(
      'auto.components.right.sidebar.checks.panel.review.detail.positive',
      'Mio also has saved {{reviewLabel}} information that it could not verify.',
      { reviewLabel }
    )
  }
  if (isRateLimitRefresh(refresh)) {
    return t(
      'auto.components.right.sidebar.checks.panel.review.detail.rate_limited',
      'Mio also could not check {{reviewLabel}} status because {{provider}} is temporarily limiting requests.',
      { reviewLabel, provider: providerName }
    )
  }
  if (refresh?.errorType === 'network') {
    return t(
      'auto.components.right.sidebar.checks.panel.review.detail.network',
      'Mio also could not check {{reviewLabel}} status because this environment could not reach {{provider}}.',
      { reviewLabel, provider: providerName }
    )
  }
  if (refresh?.status === 'error' || isHardRefreshError(refresh)) {
    return t(
      'auto.components.right.sidebar.checks.panel.review.detail.untyped',
      'Mio also could not confirm whether this branch already has a {{reviewLabel}}.',
      { reviewLabel }
    )
  }
  return undefined
}

export function transientRefreshState(
  input: ChecksPanelReviewStateInput,
  composerMode: ChecksPanelReviewState['composerMode'],
  workflowAction: ChecksPanelReviewState['workflowAction'],
  t: Translate = translate
): ChecksPanelReviewState {
  const { reviewLabel, providerName, refresh } = input
  const schedule = autoRetrySchedule(input)
  const base = {
    renderReview: false as const,
    composerMode,
    workflowAction,
    recovery: ['retry'] as ChecksPanelRecoveryAction[],
    ...schedule
  }
  const githubUnavailableCopy =
    refresh?.errorType === 'server_error'
      ? getGitHubUnavailableEmptyStateCopy(refresh.errorType, t)
      : null
  if (githubUnavailableCopy) {
    return { ...base, ...githubUnavailableCopy }
  }
  if (isRateLimitRefresh(refresh)) {
    return {
      ...base,
      title: t(
        'auto.components.right.sidebar.checks.panel.review.paused.title',
        '{{provider}} refresh paused',
        { provider: providerName }
      ),
      description: t(
        'auto.components.right.sidebar.checks.panel.review.paused.body',
        '{{provider}} is temporarily limiting requests. This can happen even when the displayed API quota is not exhausted.',
        { provider: providerName }
      )
    }
  }
  if (refresh?.errorType === 'network') {
    return {
      ...base,
      title: t(
        'auto.components.right.sidebar.checks.panel.review.network.title',
        'Could not reach {{provider}}',
        { provider: providerName }
      ),
      description: t(
        'auto.components.right.sidebar.checks.panel.review.network.body',
        'This environment could not reach {{provider}}. Check its connection, then retry.',
        { provider: providerName }
      )
    }
  }
  if (refresh?.errorType === 'unknown') {
    return {
      ...base,
      title: t(
        'auto.components.right.sidebar.checks.panel.review.unknown_error.title',
        'Could not check {{reviewLabel}} status',
        { reviewLabel }
      ),
      description: t(
        'auto.components.right.sidebar.checks.panel.review.unknown_error.body',
        'The lookup failed, so Mio could not confirm whether this branch already has a {{reviewLabel}}.',
        { reviewLabel }
      )
    }
  }
  return {
    ...base,
    title: t(
      'auto.components.right.sidebar.checks.panel.review.untyped.title',
      '{{reviewLabelCap}} status unavailable',
      { reviewLabelCap: capitalizeReviewLabel(reviewLabel) }
    ),
    description: t(
      'auto.components.right.sidebar.checks.panel.review.untyped.body',
      'Mio could not confirm whether this branch already has a {{reviewLabel}}. Retry to check again.',
      { reviewLabel }
    )
  }
}

const HARD_ERROR_COPY: Record<
  'auth' | 'permission' | 'repo_unavailable' | 'gh_unavailable',
  ChecksPanelReviewCopy
> = {
  auth: checksPanelReviewCopy(
    'auto.components.right.sidebar.checks.panel.review.auth.title',
    '{{provider}} authentication failed',
    'auto.components.right.sidebar.checks.panel.review.auth.body',
    '{{provider}} could not authenticate the credentials available in this environment. Check the {{provider}} login or environment token, then retry.'
  ),
  permission: checksPanelReviewCopy(
    'auto.components.right.sidebar.checks.panel.review.permission.title',
    '{{provider}} access denied',
    'auto.components.right.sidebar.checks.panel.review.permission.body',
    "The current {{provider}} credentials cannot read this repository's {{reviewLabel}}s. Check the account, token scopes, and repository access, then retry."
  ),
  repo_unavailable: checksPanelReviewCopy(
    'auto.components.right.sidebar.checks.panel.review.repo.title',
    '{{provider}} repository unavailable',
    'auto.components.right.sidebar.checks.panel.review.repo.body',
    '{{provider}} could not resolve or access the repository for the current remote and account. Check the remote and repository access, then retry.'
  ),
  gh_unavailable: checksPanelReviewCopy(
    'auto.components.right.sidebar.checks.panel.review.cli.title',
    '{{provider}} CLI unavailable',
    'auto.components.right.sidebar.checks.panel.review.cli.body',
    'Mio could not run {{provider}} CLI in this environment. Set it up here, then retry.'
  )
}

export function hardRefreshErrorState(
  input: ChecksPanelReviewStateInput,
  t: Translate = translate
): ChecksPanelReviewState {
  const { reviewLabel, providerName, refresh } = input
  const copy =
    HARD_ERROR_COPY[(refresh?.errorType as keyof typeof HARD_ERROR_COPY) ?? 'gh_unavailable'] ??
    HARD_ERROR_COPY.gh_unavailable
  const vars = { provider: providerName, reviewLabel }
  return {
    renderReview: false,
    title: t(copy.title.key, copy.title.fallback, vars),
    description: t(copy.body.key, copy.body.fallback, vars),
    composerMode: 'hidden',
    workflowAction: null,
    recovery: ['retry']
  }
}

const SKIPPED_COPY: Partial<
  Record<
    GitHubPRRefreshSkippedReason,
    ChecksPanelReviewCopy & { recovery: ChecksPanelRecoveryAction[] }
  >
> = {
  disconnected: {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.disconnected.title',
      'Host disconnected',
      'auto.components.right.sidebar.checks.panel.review.skipped.disconnected.body',
      "This repository's execution host is disconnected, so Mio cannot refresh {{reviewLabel}} status."
    ),
    recovery: ['retry']
  },
  bare: {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.bare.title',
      'Bare repository',
      'auto.components.right.sidebar.checks.panel.review.skipped.bare.body',
      'This repository is bare, so {{reviewLabel}} status is not available here.'
    ),
    recovery: []
  },
  archived: {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.archived.title',
      'Repository archived',
      'auto.components.right.sidebar.checks.panel.review.skipped.archived.body',
      'This repository is archived, so Mio is not refreshing {{reviewLabel}} status.'
    ),
    recovery: []
  },
  'not-git': {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.not_git.title',
      'Not a Git repository',
      'auto.components.right.sidebar.checks.panel.review.skipped.not_git.body',
      'Mio could not treat this folder as a Git repository for {{reviewLabel}} status.'
    ),
    recovery: []
  },
  'host-off': {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.host_off.title',
      'WSL host is off',
      'auto.components.right.sidebar.checks.panel.review.skipped.host_off.body',
      'Mio refreshes {{reviewLabel}} status through this project’s WSL host, which is off. Reconnect it to refresh.'
    ),
    recovery: []
  },
  remote: {
    ...checksPanelReviewCopy(
      'auto.components.right.sidebar.checks.panel.review.skipped.remote.title',
      'Remote-only context',
      'auto.components.right.sidebar.checks.panel.review.skipped.remote.body',
      'Mio could not refresh {{reviewLabel}} status for this remote context. Retry after the host is available.'
    ),
    recovery: ['retry']
  }
}

/** Returns the skipped-reason row, or `null` to defer to the missing/unknown row. */
export function skippedRefreshState(
  input: ChecksPanelReviewStateInput,
  skippedReason: GitHubPRRefreshSkippedReason,
  t: Translate = translate
): ChecksPanelReviewState | null {
  const copy = SKIPPED_COPY[skippedReason]
  if (!copy) {
    // `fresh` (and any unknown skip) with no accepted result → missing/unknown.
    return null
  }
  const vars = { reviewLabel: input.reviewLabel }
  return {
    renderReview: false,
    title: t(copy.title.key, copy.title.fallback, vars),
    description: t(copy.body.key, copy.body.fallback, vars),
    composerMode: 'hidden',
    workflowAction: null,
    recovery: copy.recovery
  }
}

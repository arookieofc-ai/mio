import type { GitHubPRMergeChipKind } from '../../github/pull-requests/merge/pull-request-merge-state'
import type { GitLabMRMergeStateKind } from '../../gitlab/gitlab-mr-merge-state'

type Translate = (key: string, fallback: string) => string

export function hostedGitHubBadgeLabel(
  kind: Exclude<GitHubPRMergeChipKind, 'draft' | 'merge_status_unavailable' | 'checks_passed'>,
  t: Translate
): string {
  switch (kind) {
    case 'merged':
      return t('auto.components.github.pr.merge.state.83ecdbb4a6', 'Merged')
    case 'closed':
      return t('auto.components.github.pr.merge.state.4f976d3450', 'Closed')
    case 'review_required':
      return t('auto.components.github.pr.merge.state.1f8eb81c0e', 'Approval required')
    case 'changes_requested':
      return t('auto.components.github.pr.merge.state.c606463dc2', 'Changes requested')
    case 'conflicts':
      return t('auto.components.github.pr.merge.state.7e8bbe3cd7', 'Conflicts')
    case 'merge_queue':
      return t('auto.components.github.pr.merge.state.b169f943e1', 'Merge when ready')
    case 'merge_queue_auto_merge_on':
      return t('auto.components.github.pr.merge.state.autoMergeOn', 'Auto-merge on')
    case 'behind':
      return t('auto.components.github.pr.merge.state.039c072f94', 'Behind')
    case 'blocked':
      return t('auto.components.github.pr.merge.state.bf5e4c6c92', 'Blocked')
    case 'checks_cancelled':
      return t('auto.components.editor.CheckRunDetailsPanel.91a4c7e2b0', 'Cancelled')
    case 'mergeable_checks_failed':
      return t('auto.components.github.pr.merge.state.87fa36ac83', 'Checks failed')
    case 'mergeable_checks_pending':
      return t('auto.components.github.pr.merge.state.4e2507176b', 'Checks pending')
    case 'mergeable_checks_passed':
    case 'mergeable':
      return t('auto.components.github.pr.merge.state.def355ff38', 'Able to merge')
    case 'checking':
      return t('auto.components.github.pr.merge.state.f958920f3a', 'Checking')
  }
}

export function hostedGitLabBadgeLabel(
  kind: Exclude<GitLabMRMergeStateKind, 'draft'>,
  t: Translate
): string {
  switch (kind) {
    case 'merged':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.fae95ae20d', 'Merged')
    case 'closed':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.88d044c42f', 'Closed')
    case 'conflicts':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.96b05e374c', 'Conflicts')
    case 'approval_required':
      return t(
        'auto.components.right.sidebar.gitlab.mr.merge.state.5105b0e584',
        'Approval required'
      )
    case 'changes_requested':
      return t(
        'auto.components.right.sidebar.gitlab.mr.merge.state.893a999c8c',
        'Changes requested'
      )
    case 'unresolved_threads':
      return t(
        'auto.components.right.sidebar.gitlab.mr.merge.state.01ab632a21',
        'Unresolved threads'
      )
    case 'checks_must_pass':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.bf628700f6', 'Checks must pass')
    case 'checks_running':
    case 'mergeable_checks_pending':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.65c847ad1e', 'Checks pending')
    case 'behind':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.382c70faeb', 'Behind')
    case 'checking':
    case 'unreported':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.195917574e', 'Checking')
    case 'blocked':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.4ecc0d90ee', 'Blocked')
    case 'unreported_checks_failed':
    case 'mergeable_checks_failed':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.49ac4fec10', 'Checks failed')
    case 'mergeable':
      return t('auto.components.right.sidebar.gitlab.mr.merge.state.04a3015a12', 'Able to merge')
  }
}

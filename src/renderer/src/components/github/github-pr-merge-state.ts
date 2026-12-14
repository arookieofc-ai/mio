import {
  getGitHubPRMergeChip,
  resolveGitHubPRMergeState,
  type GitHubPRAutoMergeActionIntent,
  type GitHubPRMergeChipKind,
  type GitHubPRMergeStateInput,
  type HostedReviewMergeTone
} from '../../../../shared/github/pull-requests/merge/pull-request-merge-state'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { mergeBadgeCopy } from '@/lib/source-control/review/hosted-review-merge-badge-copy'

export type GitHubPRAutoMergeAction = {
  kind: 'enable' | 'disable'
  label: string
  tooltip: string
}

export type GitHubPRMergeStatePresentation = {
  label: string
  tone: string
  tooltip: string
  directMergeAvailable: boolean
  autoMergeAction: GitHubPRAutoMergeAction | null
}

const MUTED_TONE = 'border-border/60 bg-background/70 text-muted-foreground'
const SUCCESS_TONE =
  'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
const WARNING_TONE = 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200'
const DANGER_TONE = 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200'
const TONE_CLASSES: Record<HostedReviewMergeTone, string> = {
  neutral: MUTED_TONE,
  success: SUCCESS_TONE,
  warning: WARNING_TONE,
  danger: DANGER_TONE
}

function presentAutoMergeAction(
  intent: GitHubPRAutoMergeActionIntent | null,
  t: Translate = translate
): GitHubPRAutoMergeAction | null {
  switch (intent) {
    case null:
      return null
    case 'disable_auto_merge':
      return {
        kind: 'disable',
        label: t('auto.components.github.pr.merge.state.48d75ae118', 'Disable auto-merge'),
        tooltip: t(
          'auto.components.github.pr.merge.state.62703b1dc4',
          'GitHub auto-merge is enabled for this pull request'
        )
      }
    case 'merge_when_ready':
      return {
        kind: 'enable',
        label: t('auto.components.github.pr.merge.state.b169f943e1', 'Merge when ready'),
        tooltip: t(
          'auto.components.github.pr.merge.state.331ebe1170',
          'Add this pull request to the GitHub merge queue'
        )
      }
    case 'enable_auto_merge':
      return {
        kind: 'enable',
        label: t('auto.components.github.pr.merge.state.4ab19a62ef', 'Enable auto-merge'),
        tooltip: t(
          'auto.components.github.pr.merge.state.8f6cb3772f',
          'Merge this pull request automatically once requirements are met'
        )
      }
  }
}

function presentMergeChipKind(
  kind: GitHubPRMergeChipKind,
  t: Translate = translate
): Pick<GitHubPRMergeStatePresentation, 'label' | 'tooltip'> {
  switch (kind) {
    case 'merged':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.83ecdbb4a6', 'Merged'),
        t('auto.components.github.pr.merge.state.62eb8d39da', 'This pull request is already merged')
      )
    case 'closed':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.4f976d3450', 'Closed'),
        t('auto.components.github.pr.merge.state.820fd21663', 'This pull request is closed')
      )
    case 'draft':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.ec8e2cebaa', 'Draft'),
        t('auto.components.github.pr.merge.state.f03028e055', 'This pull request is still a draft')
      )
    case 'review_required':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.1f8eb81c0e', 'Approval required'),
        t(
          'auto.components.github.pr.merge.state.a20db875ed',
          'GitHub requires review approval before this pull request can merge'
        )
      )
    case 'changes_requested':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.c606463dc2', 'Changes requested'),
        t(
          'auto.components.github.pr.merge.state.b289646bcd',
          'GitHub reports requested changes on this pull request'
        )
      )
    case 'conflicts':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.7e8bbe3cd7', 'Conflicts'),
        t('auto.components.github.pr.merge.state.b37d45bca9', 'GitHub reports merge conflicts')
      )
    case 'merge_queue':
    case 'merge_queue_auto_merge_on':
      return mergeBadgeCopy(
        kind === 'merge_queue_auto_merge_on'
          ? t('auto.components.github.pr.merge.state.autoMergeOn', 'Auto-merge on')
          : t('auto.components.github.pr.merge.state.b169f943e1', 'Merge when ready'),
        t(
          'auto.components.github.pr.merge.state.35ec24bc43',
          'This base branch uses GitHub merge queue'
        )
      )
    case 'merge_status_unavailable':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.bd4f27b50e', 'Merge'),
        t(
          'auto.components.github.pr.merge.state.09896aad26',
          'Merge status is unavailable for this PR'
        )
      )
    case 'behind':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.039c072f94', 'Behind'),
        t('auto.components.github.pr.merge.state.c614e2660a', 'Update the branch before merging')
      )
    case 'blocked':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.bf5e4c6c92', 'Blocked'),
        t(
          'auto.components.github.pr.merge.state.1766eb46ba',
          'GitHub reports this pull request is blocked'
        )
      )
    case 'checks_cancelled':
      return mergeBadgeCopy(
        t('auto.components.editor.CheckRunDetailsPanel.91a4c7e2b0', 'Cancelled'),
        t('auto.components.editor.CheckRunDetailsPanel.91a4c7e2b0', 'Cancelled')
      )
    case 'mergeable_checks_failed':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.87fa36ac83', 'Checks failed'),
        t(
          'auto.components.github.pr.merge.state.1432ecff30',
          'GitHub says this PR can merge, but some checks failed'
        )
      )
    case 'mergeable_checks_pending':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.4e2507176b', 'Checks pending'),
        t(
          'auto.components.github.pr.merge.state.9bd983ce8f',
          'GitHub says this PR can merge, but checks are still running'
        )
      )
    case 'mergeable_checks_passed':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.def355ff38', 'Able to merge'),
        t(
          'auto.components.github.pr.merge.state.e42c5bae67',
          'GitHub says this PR can merge and checks passed'
        )
      )
    case 'mergeable':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.def355ff38', 'Able to merge'),
        t('auto.components.github.pr.merge.state.cbf0113af6', 'GitHub says this PR can merge')
      )
    case 'checks_passed':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.a5b66afb58', 'Checks passed'),
        t(
          'auto.components.github.pr.merge.state.fbd4f57f0a',
          'Checks passed. Merge eligibility will be checked again before merging.'
        )
      )
    case 'checking':
      return mergeBadgeCopy(
        t('auto.components.github.pr.merge.state.f958920f3a', 'Checking'),
        t(
          'auto.components.github.pr.merge.state.a80132573b',
          'GitHub is still computing this pull request merge status'
        )
      )
  }
}

export function presentGitHubPRMergeState(
  item: GitHubPRMergeStateInput,
  t?: Translate
): GitHubPRMergeStatePresentation {
  const decision = resolveGitHubPRMergeState(item)
  const chip = getGitHubPRMergeChip(decision.kind, item)
  return {
    ...presentMergeChipKind(chip.kind, t),
    tone: TONE_CLASSES[chip.tone],
    directMergeAvailable: decision.directMergeAvailable,
    autoMergeAction: presentAutoMergeAction(decision.autoMergeAction, t)
  }
}

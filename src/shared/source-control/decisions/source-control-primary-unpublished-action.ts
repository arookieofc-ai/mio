import { disabledPrimaryAction, primaryAction } from './source-control-primary-action-presentation'
import type {
  SourceControlPrimaryActionDecision,
  SourceControlPrimaryActionDecisionInputs
} from './source-control-primary-action-decision-types'

export function resolveUnpublishedSourceControlPrimaryAction({
  hasCurrentBranch,
  isPRStateLoading,
  prState
}: Pick<
  SourceControlPrimaryActionDecisionInputs,
  'hasCurrentBranch' | 'isPRStateLoading' | 'prState'
>): SourceControlPrimaryActionDecision {
  if (!hasCurrentBranch) {
    return disabledPrimaryAction('commit', 'checkout_branch_before_publish')
  }

  if (isPRStateLoading) {
    return disabledPrimaryAction('commit', 'checking_review_status')
  }

  if (prState === 'merged') {
    return disabledPrimaryAction('commit', 'review_already_merged')
  }

  return primaryAction('publish', 'publish_branch')
}

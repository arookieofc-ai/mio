import { stepWithMatchingSubtitle, type ExploreStepCopy } from './explore-step-copy'

export type ReviewStepId = 'notes' | 'pr-view' | 'ship'

export type ReviewStep = ExploreStepCopy<ReviewStepId>

export const REVIEW_STEPS: readonly ReviewStep[] = [
  {
    id: 'notes',
    name: 'Notes',
    subtitle: 'Notes & diffs',
    description: 'Send focused review notes to an agent.'
  },
  {
    id: 'pr-view',
    name: 'PR checks',
    subtitle: 'PR checks & comments',
    description: 'See PR status in the Checks tab.'
  },
  stepWithMatchingSubtitle('ship', 'Ship with AI', 'Let AI prepare commit and PR drafts for you.')
] as const

export function getReviewSteps(): readonly ReviewStep[] {
  return REVIEW_STEPS
}

import { englishTranslate, type CopyTranslate } from '../../i18n/english-translate'
import type { ExploreStepCopy } from './explore-step-copy'

export type ReviewStepId = 'notes' | 'pr-view' | 'ship'

export type ReviewStep = ExploreStepCopy<ReviewStepId>

export function buildReviewSteps(t: CopyTranslate): readonly ReviewStep[] {
  return [
    {
      id: 'notes',
      name: t('featureWall.steps.notes.name', 'Notes'),
      subtitle: t('featureWall.steps.notes.subtitle', 'Notes & diffs'),
      description: t(
        'featureWall.steps.notes.description',
        'Send focused review notes to an agent.'
      )
    },
    {
      id: 'pr-view',
      name: t('featureWall.steps.prView.name', 'PR checks'),
      subtitle: t('featureWall.steps.prView.subtitle', 'PR checks & comments'),
      description: t('featureWall.steps.prView.description', 'See PR status in the Checks tab.')
    },
    {
      id: 'ship',
      name: t('featureWall.steps.ship.name', 'Ship with AI'),
      subtitle: t('featureWall.steps.ship.name', 'Ship with AI'),
      description: t(
        'featureWall.steps.ship.description',
        'Let AI prepare commit and PR drafts for you.'
      )
    }
  ]
}

export const REVIEW_STEPS: readonly ReviewStep[] = buildReviewSteps(englishTranslate)

export function getReviewSteps(): readonly ReviewStep[] {
  return REVIEW_STEPS
}

import { englishTranslate } from '../../i18n/english-translate'
import { buildFeatureWallSetupChecklistCopy } from './feature-wall-setup-checklist-copy'
import { stepWithMatchingSubtitle, type ExploreStepCopy } from './explore-step-copy'

export type FeatureWallSetupStep = ExploreStepCopy<FeatureWallSetupStepId>

export const FEATURE_WALL_SETUP_PARALLEL_WORK_STEP_IDS = [
  'two-worktrees',
  'browser'
] as const satisfies readonly FeatureWallSetupStepId[]

export type FeatureWallSetupSectionId = 'parallel-work' | 'setup'

export type FeatureWallSetupStepId = keyof ReturnType<typeof buildFeatureWallSetupChecklistCopy>
export const FEATURE_WALL_SETUP_STEPS: readonly FeatureWallSetupStep[] = Object.entries(
  buildFeatureWallSetupChecklistCopy(englishTranslate)
).map(([id, { name, description }]) =>
  stepWithMatchingSubtitle(id as FeatureWallSetupStepId, name, description)
)

export const FEATURE_WALL_SETUP_STEP_IDS: FeatureWallSetupStepId[] = FEATURE_WALL_SETUP_STEPS.map(
  (step) => step.id
)

export function getFeatureWallSetupSteps(): readonly FeatureWallSetupStep[] {
  return FEATURE_WALL_SETUP_STEPS
}

export function getFeatureWallSetupSectionId(
  stepId: FeatureWallSetupStepId
): FeatureWallSetupSectionId {
  return FEATURE_WALL_SETUP_PARALLEL_WORK_STEP_IDS.includes(
    stepId as (typeof FEATURE_WALL_SETUP_PARALLEL_WORK_STEP_IDS)[number]
  )
    ? 'parallel-work'
    : 'setup'
}

export function getFeatureWallSetupStepsForSection(
  sectionId: FeatureWallSetupSectionId
): readonly FeatureWallSetupStep[] {
  return FEATURE_WALL_SETUP_STEPS.filter(
    (step) => getFeatureWallSetupSectionId(step.id) === sectionId
  )
}

export function getFirstIncompleteFeatureWallSetupStepId(
  stepDone: Partial<Record<FeatureWallSetupStepId, boolean>>
): FeatureWallSetupStepId {
  // Onboarding prioritizes Setup; durable definitions retain their original order.
  const setupStep = getFeatureWallSetupStepsForSection('setup').find((step) => !stepDone[step.id])
  if (setupStep) {
    return setupStep.id
  }
  const parallelStep = getFeatureWallSetupStepsForSection('parallel-work').find(
    (step) => !stepDone[step.id]
  )
  return parallelStep?.id ?? FEATURE_WALL_SETUP_STEPS[0].id
}

export function isFeatureWallSetupStepId(value: unknown): value is FeatureWallSetupStepId {
  return (
    typeof value === 'string' &&
    FEATURE_WALL_SETUP_STEP_IDS.includes(value as FeatureWallSetupStepId)
  )
}

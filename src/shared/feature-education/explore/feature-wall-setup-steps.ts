import { stepWithMatchingSubtitle, type ExploreStepCopy } from './explore-step-copy'

export type FeatureWallSetupStep = ExploreStepCopy<FeatureWallSetupStepId>

export const FEATURE_WALL_SETUP_PARALLEL_WORK_STEP_IDS = [
  'two-worktrees',
  'browser'
] as const satisfies readonly FeatureWallSetupStepId[]

export type FeatureWallSetupSectionId = 'parallel-work' | 'setup'

const FEATURE_WALL_SETUP_STEP_DEFINITIONS = [
  stepWithMatchingSubtitle(
    'two-worktrees',
    'Work on two tasks at once',
    'Work in 2 different worktrees at once. Each one is isolated (even in the same project). Perfect for working on 2 features at once.'
  ),
  stepWithMatchingSubtitle(
    'browser',
    "Use Mio's browser",
    'Browse your web app without leaving Mio. Grab any element and send its exact source and styles to an agent with one click.'
  ),
  stepWithMatchingSubtitle(
    'notifications',
    'Turn on notifications',
    'Know the moment an agent finishes, needs attention, or gets blocked.'
  ),
  stepWithMatchingSubtitle(
    'default-agent',
    'Choose your default agent',
    'Start new work faster with your preferred agent already selected.'
  ),
  stepWithMatchingSubtitle(
    'agent-capabilities',
    'Give agents Mio skills',
    "Install the skills agents use to drive Mio's browser, control your computer, and coordinate multi-step work."
  ),
  stepWithMatchingSubtitle(
    'task-sources',
    'Connect integrations',
    'Start an agent from a task in one click and keep PR status in view.'
  ),
  stepWithMatchingSubtitle(
    'setup-script',
    'Automate workspace setup',
    'Run install and setup commands automatically so every new worktree is ready for agents.'
  ),
  stepWithMatchingSubtitle(
    'add-two-repos',
    'Start work in multiple repos',
    'Bring your key repos into Mio so you can start agent work without hunting for folders.'
  )
] as const

export type FeatureWallSetupStepId = (typeof FEATURE_WALL_SETUP_STEP_DEFINITIONS)[number]['id']
export const FEATURE_WALL_SETUP_STEPS: readonly FeatureWallSetupStep[] =
  FEATURE_WALL_SETUP_STEP_DEFINITIONS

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

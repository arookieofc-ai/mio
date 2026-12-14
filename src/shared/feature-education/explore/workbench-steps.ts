// Match agents-orchestration-steps so Explore Mio renders both step sequences through the same rail/body.

import { stepWithMatchingSubtitle, type ExploreStepCopy } from './explore-step-copy'

export type WorkbenchStepId = 'terminal' | 'editor' | 'browser'

export type WorkbenchStep = ExploreStepCopy<WorkbenchStepId>

export const WORKBENCH_STEPS: readonly WorkbenchStep[] = [
  stepWithMatchingSubtitle(
    'terminal',
    'Terminal',
    'Keep your agents, tests, and dev logs visible at once.'
  ),
  stepWithMatchingSubtitle(
    'editor',
    'Editor',
    'Use our Notion-style markdown editor to write notes without leaving Mio.'
  ),
  stepWithMatchingSubtitle(
    'browser',
    'Browser',
    "Run your app in Mio's browser, send selected UI elements to agents, and let your agents interact with your webpage."
  )
] as const

export function getWorkbenchSteps(): readonly WorkbenchStep[] {
  return WORKBENCH_STEPS
}

// Match agents-orchestration-steps so Explore Mio renders both step sequences through the same rail/body.

import { englishTranslate, type CopyTranslate } from '../../i18n/english-translate'
import type { ExploreStepCopy } from './explore-step-copy'

export type WorkbenchStepId = 'terminal' | 'editor' | 'browser'

export type WorkbenchStep = ExploreStepCopy<WorkbenchStepId>

export function buildWorkbenchSteps(t: CopyTranslate): readonly WorkbenchStep[] {
  return [
    {
      id: 'terminal',
      name: t('featureWall.steps.terminal.name', 'Terminal'),
      subtitle: t('featureWall.steps.terminal.name', 'Terminal'),
      description: t(
        'featureWall.steps.terminal.description',
        'Keep your agents, tests, and dev logs visible at once.'
      )
    },
    {
      id: 'editor',
      name: t('featureWall.steps.editor.name', 'Editor'),
      subtitle: t('featureWall.steps.editor.name', 'Editor'),
      description: t(
        'featureWall.steps.editor.description',
        'Use our Notion-style markdown editor to write notes without leaving Mio.'
      )
    },
    {
      id: 'browser',
      name: t('featureWall.steps.browser.name', 'Browser'),
      subtitle: t('featureWall.steps.browser.name', 'Browser'),
      description: t(
        'featureWall.steps.browser.description',
        "Run your app in Mio's browser, send selected UI elements to agents, and let your agents interact with your webpage."
      )
    }
  ]
}

export const WORKBENCH_STEPS: readonly WorkbenchStep[] = buildWorkbenchSteps(englishTranslate)

export function getWorkbenchSteps(): readonly WorkbenchStep[] {
  return WORKBENCH_STEPS
}

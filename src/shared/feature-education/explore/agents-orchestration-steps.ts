// Per-step copy for the agents-orchestration tile in the Explore Mio modal.

import { englishTranslate, type CopyTranslate } from '../../i18n/english-translate'
import type { ExploreStepCopy } from './explore-step-copy'

export type AgentsStepId = 'statuses' | 'usage' | 'orchestration'

export type AgentsStep = ExploreStepCopy<AgentsStepId> & { readonly optional?: boolean }

export function buildAgentsSteps(t: CopyTranslate): readonly AgentsStep[] {
  return [
    {
      id: 'statuses',
      name: t('featureWall.steps.statuses.name', 'Visibility'),
      subtitle: t('featureWall.steps.statuses.subtitle', 'Agent Visibility'),
      description: t(
        'featureWall.steps.statuses.description',
        'Know which agents are working, waiting, live, or blocked.'
      )
    },
    {
      id: 'orchestration',
      name: t('featureWall.steps.orchestration.name', 'Orchestration'),
      subtitle: t('featureWall.steps.orchestration.name', 'Orchestration'),
      description: t(
        'featureWall.steps.orchestration.description',
        'Enable agents to manage and coordinate Mio workspaces to execute larger tasks.'
      )
    },
    {
      id: 'usage',
      name: t('featureWall.steps.usage.name', 'Usage'),
      subtitle: t('featureWall.steps.usage.name', 'Usage'),
      description: t(
        'featureWall.steps.usage.description',
        'Watch your usage and rate limits across every connected account, so you know when to switch.'
      ),
      optional: true
    }
  ]
}

export const AGENTS_STEPS: readonly AgentsStep[] = buildAgentsSteps(englishTranslate)

export function getAgentsSteps(): readonly AgentsStep[] {
  return AGENTS_STEPS
}

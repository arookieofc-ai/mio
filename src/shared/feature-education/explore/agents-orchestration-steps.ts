// Per-step copy for the agents-orchestration tile in the Explore Mio modal.

import { stepWithMatchingSubtitle, type ExploreStepCopy } from './explore-step-copy'

export type AgentsStepId = 'statuses' | 'usage' | 'orchestration'

export type AgentsStep = ExploreStepCopy<AgentsStepId> & { readonly optional?: boolean }

export const AGENTS_STEPS: readonly AgentsStep[] = [
  {
    id: 'statuses',
    name: 'Visibility',
    subtitle: 'Agent Visibility',
    description: 'Know which agents are working, waiting, live, or blocked.'
  },
  stepWithMatchingSubtitle(
    'orchestration',
    'Orchestration',
    'Enable agents to manage and coordinate Mio workspaces to execute larger tasks.'
  ),
  {
    ...stepWithMatchingSubtitle(
      'usage',
      'Usage',
      'Watch your usage and rate limits across every connected account, so you know when to switch.'
    ),
    optional: true
  }
] as const

export function getAgentsSteps(): readonly AgentsStep[] {
  return AGENTS_STEPS
}

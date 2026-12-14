import { catalogEffortOption } from './catalog-effort-option'
import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog, CatalogOption } from './agent-session-option-catalog-types'

const CODEBUDDY_EFFORT: CatalogOption = catalogEffortOption(
  [
    { value: 'minimal', label: 'Minimal' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
    { value: 'xhigh', label: 'Extra high' },
    { value: 'max', label: 'Max' }
  ],
  'medium',
  {
    ...agentChoiceCliApply(
      'codebuddy',
      [
        {
          kind: 'value',
          names: ['--effort'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--effort'
    )
  }
)

export const CODEBUDDY_SESSION_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  // Stable CLI aliases let CodeBuddy resolve the account's current model choices.
  models: [
    { id: 'default-model', label: 'Default' },
    { id: 'fast-model', label: 'Fast' },
    { id: 'balanced-model', label: 'Balanced' },
    { id: 'primary-model', label: 'Primary' },
    { id: 'deep-model', label: 'Deep' }
  ].map((model) => ({ ...model, options: [CODEBUDDY_EFFORT] })),
  modelApply: {
    ...agentChoiceCliApply(
      'codebuddy',
      [
        {
          kind: 'value',
          names: ['--model'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--model'
    )
  },
  unknownModelOptions: [CODEBUDDY_EFFORT]
}

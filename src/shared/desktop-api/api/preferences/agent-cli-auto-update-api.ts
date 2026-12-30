import type { AgentCliAutoUpdateHostState as AgentCliAutoUpdateState } from '../../../updater/agent-cli-update-mode'

export type { AgentCliAutoUpdateState }

export type AgentCliAutoUpdateAnswerMode = 'auto' | 'remind'

export type AgentCliAutoUpdateAnswerResult = { saved: boolean }

/** Desktop preload bridge for the host-owned default-on card; absent on older hosts. */
export type AgentCliAutoUpdateApi = {
  getState: () => Promise<AgentCliAutoUpdateState>
  evaluate: () => Promise<void>
  answerCard: (args: {
    mode: AgentCliAutoUpdateAnswerMode
  }) => Promise<AgentCliAutoUpdateAnswerResult>
  onChanged: (callback: (state: AgentCliAutoUpdateState) => void) => () => void
}

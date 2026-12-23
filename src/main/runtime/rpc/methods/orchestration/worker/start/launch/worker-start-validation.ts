import { isTuiAgent } from '../../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  isTuiAgentEnabled,
  TUI_AGENT_AUTO_PICK_ORDER
} from '../../../../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../../../../../../../../shared/agent-launch/catalog/tui-agent'
import type { MioRuntimeService } from '../../../../../../mio-runtime'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import type { FederationAttachStartInput } from '../../../../../../../../shared/rpc-contract/orchestration/orchestration-federation-start-params'
import {
  assertWorkerLaunchPreferencesCreateTerminal,
  createWorkerLaunchReceipt,
  resolveWorkerLaunchPreferences
} from './worker-launch-preferences'
import type { WorkerStartInput } from '../worker-start-input'

type WorkerStartLaunch = ReturnType<typeof resolveWorkerLaunchPreferences>

const TERMINAL_WITH_AGENT_REFUSAL =
  '--terminal continues the agent already running there, in its current conversation. To start fresh, use --worktree or --agent without --terminal.'

function rejectCreationAndSetupOptions(
  params: {
    name?: string
    repo?: string
    baseBranch?: string
    setup?: string
    setupSource?: string
    terminal?: string
  },
  creation: { remote: boolean; selectors: readonly string[] }
): void {
  const options = [
    ...(params.name ? ['--name'] : []),
    ...(params.repo ? ['--repo'] : []),
    ...(params.baseBranch ? ['--base-branch'] : []),
    ...(params.setup ? ['--setup'] : []),
    ...(params.setupSource ? ['setupSource'] : [])
  ]
  if (options.length === 0) {
    return
  }
  const list = options.join(', ')
  const target = `${creation.remote ? 'remote ' : ''}${creation.selectors.join(' or ')} worktrees`
  const selectorHint = creation.selectors.map((selector) => `--worktree ${selector}`).join(' or ')
  const extras = [
    ...(creation.remote && !params.repo ? ['--repo <repo>'] : []),
    ...(params.terminal ? ['--agent <agent>'] : [])
  ]
  const extraText = extras.length > 0 ? ` with ${extras.join(' and ')}` : ''
  const folderRepoHint =
    creation.remote || params.repo ? '' : ' A folder workspace also needs --repo <repo>.'
  const createPrefix = params.terminal ? 'Or remove --terminal and pass' : 'Or pass'
  throw new OrchestrationError(
    'invalid_argument',
    `Creation and setup options (${list}) apply only to ${target}.`,
    {
      invalidOptions: options,
      nextSteps: [
        `Remove ${list} when reusing an existing worktree or terminal.`,
        `${createPrefix} ${selectorHint}${extraText} to create a new worktree.${folderRepoHint}`
      ]
    }
  )
}

export function validateFederatedWorkerStartPlacement(
  params: WorkerStartInput,
  createsWorktree: boolean
): void {
  if (createsWorktree && !params.repo) {
    throw new OrchestrationError(
      'invalid_argument',
      'Remote new-child and new-top-level require an explicit --repo from remote discovery.'
    )
  }
  if (createsWorktree && params.terminal) {
    throw new OrchestrationError(
      'invalid_argument',
      '--terminal cannot combine with remote new-worktree creation.'
    )
  }
  if (!createsWorktree) {
    rejectCreationAndSetupOptions(params, {
      remote: true,
      selectors: ['new-child', 'new-top-level']
    })
  }
  if (params.terminal && params.agent) {
    throw new OrchestrationError('invalid_argument', TERMINAL_WITH_AGENT_REFUSAL)
  }
  if (!params.terminal && !params.agent) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'A configured --agent is required when remote worker-start creates a terminal.'
    )
  }
}

export function prepareLocalWorkerStart(args: {
  params: WorkerStartInput
  createsWorktree: boolean
  runtime: MioRuntimeService
  openCodeModelLaunchSupported?: boolean
}): { agent: TuiAgent | undefined; launch: WorkerStartLaunch } {
  const { params, createsWorktree, runtime } = args
  assertWorkerLaunchPreferencesCreateTerminal(params)
  if (params.terminal && params.agent) {
    throw new OrchestrationError('invalid_argument', TERMINAL_WITH_AGENT_REFUSAL)
  }
  if (createsWorktree && params.terminal) {
    throw new OrchestrationError(
      'invalid_argument',
      '--terminal cannot combine with new-worktree creation.'
    )
  }
  if (!createsWorktree) {
    rejectCreationAndSetupOptions(params, {
      remote: false,
      selectors: ['new-child', 'new-top-level']
    })
  }
  return resolveWorkerStartAgent({
    runtime,
    openCodeModelLaunchSupported: args.openCodeModelLaunchSupported,
    createsWorktree,
    terminal: params.terminal,
    agent: params.agent,
    model: params.model,
    effort: params.effort,
    inheritedLaunchPreferences: params.inheritedLaunchPreferences,
    missingAgentMessage: 'A configured --agent is required when worker-start creates a terminal.'
  })
}

export function prepareFederationAttachmentWorkerStart(args: {
  params: FederationAttachStartInput
  createsWorktree: boolean
  runtime: MioRuntimeService
  openCodeModelLaunchSupported?: boolean
}): { agent: TuiAgent | undefined; launch: WorkerStartLaunch } {
  const { params, createsWorktree, runtime } = args
  assertWorkerLaunchPreferencesCreateTerminal(params)
  if (createsWorktree && !params.repo) {
    throw new OrchestrationError(
      'invalid_argument',
      'A remote new-top-level worktree requires an explicit --repo.'
    )
  }
  if (createsWorktree && params.terminal) {
    throw new OrchestrationError(
      'invalid_argument',
      '--terminal cannot combine with remote new-worktree creation.'
    )
  }
  if (!createsWorktree) {
    rejectCreationAndSetupOptions(params, { remote: true, selectors: ['new-top-level'] })
  }
  if (params.terminal && params.agent) {
    throw new OrchestrationError('invalid_argument', TERMINAL_WITH_AGENT_REFUSAL)
  }
  return resolveWorkerStartAgent({
    runtime,
    openCodeModelLaunchSupported: args.openCodeModelLaunchSupported,
    createsWorktree,
    terminal: params.terminal,
    agent: params.agent,
    model: params.model,
    effort: params.effort,
    missingAgentMessage:
      'A configured --agent is required when federated worker-start creates a terminal.'
  })
}

function resolveWorkerStartAgent(args: {
  runtime: MioRuntimeService
  openCodeModelLaunchSupported?: boolean
  createsWorktree: boolean
  terminal?: string
  agent?: string
  model?: string
  effort?: string
  inheritedLaunchPreferences?: boolean
  missingAgentMessage: string
}): { agent: TuiAgent | undefined; launch: WorkerStartLaunch } {
  const agent = args.agent
    ? isTuiAgent(args.agent)
      ? args.agent
      : args.runtime.resolveOrchestrationAgentLauncher?.(args.agent)
    : undefined
  if (!args.terminal && !agent) {
    const { disabledTuiAgents } = args.runtime.getClientSettings()
    const agents = TUI_AGENT_AUTO_PICK_ORDER.filter((id) =>
      isTuiAgentEnabled(id, disabledTuiAgents)
    )
    throw new OrchestrationError(
      'agent_unconfigured',
      agents.length
        ? `${args.missingAgentMessage} Pass --agent with one of: ${agents.join(', ')}.`
        : args.missingAgentMessage
    )
  }
  if (agent) {
    args.runtime.validateOrchestrationAgentLauncher(agent)
    return {
      agent,
      launch: resolveWorkerLaunchPreferences({
        agent,
        openCodeModelLaunchSupported: args.openCodeModelLaunchSupported,
        createsWorktree: args.createsWorktree,
        model: args.model,
        effort: args.effort,
        inheritedLaunchPreferences: args.inheritedLaunchPreferences
      })
    }
  }
  return {
    agent: undefined,
    launch: {
      preferences: undefined,
      receipt: createWorkerLaunchReceipt({ agent: null })
    }
  }
}

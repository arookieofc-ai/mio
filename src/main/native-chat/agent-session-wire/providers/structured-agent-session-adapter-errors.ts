import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import {
  promptAnswerProblemOf,
  type AgentSessionPromptAnswerProblem
} from '../../../../shared/agent-session/failures/agent-session-prompt-answer-problem'
import type { AgentSessionRefusalReason } from '../../../../shared/agent-session/failures/agent-session-refusal-details'

export class AgentSessionAcquisitionRefusal extends Error {
  readonly code = 'agent_session_operation_invalid'

  constructor(
    message: string,
    /** UI refusal reason; message stays in logs. Defaults to providerStartFailed. */
    readonly reason: AgentSessionRefusalReason<'agent_session_operation_invalid'> = 'providerStartFailed',
    readonly account?: AgentSessionAccountKind
  ) {
    super(message)
    this.name = 'AgentSessionAcquisitionRefusal'
  }

  static historyTooLarge(message: string): AgentSessionAcquisitionRefusal {
    return new AgentSessionAcquisitionRefusal(message, 'historyTooLarge')
  }
}

export class AgentSessionPromptUnavailableError extends Error {
  constructor(itemId: string) {
    super(`The provider is no longer waiting on ${itemId}.`)
    this.name = 'AgentSessionPromptUnavailableError'
  }
}

/** Reject before journal commit when a provider reply cannot be constructed. */
export class AgentSessionPromptAnswerRejectedError extends Error {
  readonly answerProblem?: AgentSessionPromptAnswerProblem

  constructor(message: string, options?: ErrorOptions) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'AgentSessionPromptAnswerRejectedError'
    this.answerProblem = promptAnswerProblemOf(options?.cause)
  }
}

export type AgentSessionPreSpawnReason = Extract<
  AgentSessionRefusalReason<'agent_session_operation_invalid'>,
  | 'managedAccountEnvOverride'
  | 'accountSwitchInProgress'
  | 'managedAccountUnsupported'
  | 'launchFolderMissing'
  | 'historyInOtherAccount'
  | 'claudeAccountFolderMissing'
  | 'claudeAccountSetupFailed'
  | 'agentCommandNotRunnable'
  | 'cliMissing'
  | 'runtimeNotInstalled'
  | 'conversationOpenInTerminal'
  | 'launchPreparationFailed'
>

/** First-hand proof that acquisition spawned no process. */
export class AgentSessionPreSpawnError extends Error {
  /** Absent reasons are log-only; wrapped pre-spawn errors retain theirs. */
  readonly reason: AgentSessionPreSpawnReason | undefined

  constructor(
    cause: unknown,
    options: { reason?: AgentSessionPreSpawnReason; message?: string } = {}
  ) {
    super(options.message ?? (cause instanceof Error ? cause.message : String(cause)), { cause })
    this.name = 'AgentSessionPreSpawnError'
    this.reason = options.reason ?? (isAgentSessionPreSpawnError(cause) ? cause.reason : undefined)
  }
}

export function isAgentSessionPreSpawnError(error: unknown): error is AgentSessionPreSpawnError {
  return error instanceof Error && error.name === 'AgentSessionPreSpawnError'
}

/** Mio's own launch preparation on the host failed; a refusal it already named keeps its reason. */
export function launchPreparationFailure(error: unknown): AgentSessionPreSpawnError {
  return isAgentSessionPreSpawnError(error) && error.reason
    ? error
    : new AgentSessionPreSpawnError(error, { reason: 'launchPreparationFailed' })
}

/** The requested account changed before its launch was verified; refuse instead of falling back. */
export function launchAccountFencedError(): AgentSessionPreSpawnError {
  const fenced = new Error('the account changed before the agent launched')
  fenced.name = 'LaunchAccountFenced'
  return new AgentSessionPreSpawnError(fenced, { reason: 'accountSwitchInProgress' })
}

/** Anywhere in a start failure's causes: the launch was fenced to another account. */
export function isLaunchAccountFenced(error: unknown, depth = 0): boolean {
  if (depth >= 6 || !(error instanceof Error)) {
    return false
  }
  if (error.name === 'LaunchAccountFenced') {
    return true
  }
  if (error instanceof AggregateError) {
    return error.errors.some((inner) => isLaunchAccountFenced(inner, depth + 1))
  }
  return isLaunchAccountFenced(error.cause, depth + 1)
}

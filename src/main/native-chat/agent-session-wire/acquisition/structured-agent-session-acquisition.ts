import { recordStructuredChatAgentStart } from '../../../telemetry/structured-chat-dispatch'
import { takeProviderRelayRunPlacement } from '../../../provider-relay/app-provider-relays'
import { tuiAgentToAgentKind } from '../../../../shared/agent-status/identity/agent-kind'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isDeepStrictEqual } from 'node:util'
import { abortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type {
  AgentSessionProcessIdentity,
  AgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-record'
import '../providers/structured-agent-session-adapter'
import {
  AgentSessionAcquisitionRefusal,
  AgentSessionPreSpawnError,
  isAgentSessionPreSpawnError,
  launchAccountFencedError
} from '../providers/structured-agent-session-adapter-errors'
import { rethrowAfterAgentSessionAcquisitionCleanup } from '../termination/structured-agent-session-provider-exit-proof'
import { journalIdentityFor } from './structured-agent-session-attach'
import type { AttachFlowInput } from './structured-agent-session-attach-flow'
import '../startup/structured-agent-session-startup-attempt'
import { mintStructuredAgentSessionStartupAttempt } from '../startup/structured-agent-session-startup-attempt-mint'
import { noteAgentProcessChat } from '../../../memory/agent-process-registry'
import { isNativeLocalLocation } from '../../../../shared/execution-host/execution-host'
import { validAccountId } from '../../../runtime/agent-session/launch/structured-agent-account-route'

/** Runtime labels identify the holder, not process identity. */
function sameOwnerProcess(
  stored: AgentSessionProcessIdentity,
  acquired: AgentSessionProcessIdentity
): boolean {
  const { runtime: _storedRuntime, ...storedProcess } = stored
  const { runtime: _acquiredRuntime, ...acquiredProcess } = acquired
  return isDeepStrictEqual(storedProcess, acquiredProcess)
}

/** Spawn makes a reservation real; the store grants write authority afterward. */
export async function acquireOwner(
  input: AttachFlowInput,
  record: AgentSessionRecord
): Promise<{
  record: AgentSessionRecord
  acquisitionGeneration: string
  accountHome?: AgentSessionAccountHome
  accountKey?: string
}> {
  const fence = record.lease.runtimeFence
  const spawnToken = record.lease.reservedSpawnToken
  if (!spawnToken) {
    throw new Error('agent_session_ownership_unknown')
  }
  try {
    try {
      await input.onAcquiring?.()
    } catch (error) {
      throw new AgentSessionPreSpawnError(error)
    }
    const permissionMode = await input.launchPermissionMode?.(record)
    try {
      await input.assertNoTerminalWriter?.(record)
    } catch (error) {
      // Not a code: a code message would travel as the census's own conflict, not this reason.
      throw new AgentSessionPreSpawnError(error, {
        reason: 'conversationOpenInTerminal',
        message: 'a terminal may still be writing this conversation'
      })
    }
    // Right before the spawn: a close, Stop or quit that landed during any wait above launches nothing.
    if (input.acquireSignal?.aborted) {
      throw new AgentSessionPreSpawnError(abortSignalReason(input.acquireSignal))
    }
    if (
      input.accountFence &&
      (record.provider !== 'codex' || !isNativeLocalLocation(record.location))
    ) {
      throw launchAccountFencedError()
    }
    const target = input.targetAccount
    // A named-account start launches only for a current target on this host whose adapter can prove
    // the acquire landed on it; an attempt declared in the params without a bound target naming the
    // same account has no proof at all.
    const attemptAccount = input.params.account
    if (
      (attemptAccount !== undefined &&
        (target === undefined || target.accountId !== attemptAccount.accountId)) ||
      (target !== undefined &&
        ((record.provider !== 'claude' && record.provider !== 'codex') ||
          !isNativeLocalLocation(record.location) ||
          !validAccountId(target.accountId) ||
          !input.adapter.supportsTargetAccount?.(record.provider) ||
          !target.current()))
    ) {
      throw launchAccountFencedError()
    }
    const attempt = mintStructuredAgentSessionStartupAttempt({
      record,
      identity: journalIdentityFor(record, input.params),
      // Retry the existing reservation instead of spawning a second child.
      spawnToken,
      ...(permissionMode ? { permissionMode } : {}),
      ...(input.eventSink ? { events: input.eventSink } : {}),
      ...(input.acquireSignal ? { signal: input.acquireSignal } : {}),
      ...(input.startupOptions ? { startupOptions: input.startupOptions } : {}),
      ...(input.startupAttemptId ? { attemptId: input.startupAttemptId } : {}),
      ...(input.accountFence ? { accountFence: input.accountFence } : {})
    })
    const progress = input.onStartupAttempt?.(attempt)
    const acquired = await input.adapter.acquire({
      ...attempt,
      ...(attemptAccount ? { account: attemptAccount } : {}),
      ...(target ? { targetAccount: target } : {}),
      ...(input.recordPhase ? { recordPhase: input.recordPhase } : {}),
      onSpawned: async (process) => {
        progress?.spawned()
        record = await input.store.commitProcessIdentity({
          sessionId: record.sessionId,
          fence,
          process,
          placement: takeProviderRelayRunPlacement(record.sessionId),
          now: input.now()
        })
      }
    })
    if (record.lease.ownerProcess === null) {
      await input.store.commitProcessIdentity({
        sessionId: record.sessionId,
        fence,
        process: acquired.process,
        placement: takeProviderRelayRunPlacement(record.sessionId),
        now: input.now()
      })
    } else if (!sameOwnerProcess(record.lease.ownerProcess, acquired.process)) {
      throw new Error('agent_session_ownership_unknown')
    }
    // Only a provider on this machine's own process table can be sampled for its chat's row.
    if (!acquired.process.sshTargetId && isNativeLocalLocation(record.location)) {
      noteAgentProcessChat(acquired.process.pid, record.sessionId)
    }
    if (target) {
      try {
        const home = acquired.accountHome
        if (
          acquired.reattached ||
          acquired.process.sshTargetId ||
          !home ||
          !('variable' in home) ||
          home.variable !== (record.provider === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME') ||
          !home.path.trim() ||
          (acquired.accountKey ?? null) !== target.accountId ||
          !acquired.verifyTargetAccount
        ) {
          throw new Error('Missing selected account proof')
        }
        await acquired.verifyTargetAccount()
        input.acquireSignal?.throwIfAborted()
        if (!target.current()) {
          throw new Error('the account changed before the named-account start proved')
        }
      } catch {
        // A process exists. Always reap it, even if a provider threw a pre-spawn error.
        throw new AgentSessionAcquisitionRefusal(
          'The selected account could not be verified.',
          'accountSwitchInProgress'
        )
      }
    }
    const proved = await input.store.proveOwner({
      sessionId: record.sessionId,
      fence,
      ...(acquired.link ? { link: acquired.link } : {}),
      ...(acquired.accountHome ? { launchedAccountHome: acquired.accountHome } : {}),
      ...(acquired.accountKey ? { launchedAccountId: acquired.accountKey } : {}),
      ...(acquired.reattached ? { reattached: true as const } : {}),
      ...(acquired.movedAccountHome ? { movedAccountHome: acquired.movedAccountHome } : {}),
      ...(acquired.accountRecipe
        ? {
            accountAcquisition: {
              generation: acquired.acquisitionGeneration,
              recipe: acquired.accountRecipe
            }
          }
        : {}),
      now: input.now()
    })
    if (record.lease.claimStatus !== 'live') {
      recordStructuredChatAgentStart(
        {
          agent_kind: isTuiAgent(record.provider) ? tuiAgentToAgentKind(record.provider) : 'other',
          launch_source: 'unknown',
          request_kind: record.providerHandleChain.length > 0 ? 'resume' : 'new'
        },
        input.telemetryCaller ?? (() => input.callerKey)
      )
    }
    return {
      record: proved,
      acquisitionGeneration: acquired.acquisitionGeneration,
      ...(acquired.accountHome ? { accountHome: acquired.accountHome } : {}),
      ...(acquired.accountKey !== undefined ? { accountKey: acquired.accountKey } : {})
    }
  } catch (error) {
    if (isAgentSessionPreSpawnError(error)) {
      throw error
    }
    return rethrowAfterAgentSessionAcquisitionCleanup(input.adapter, record.sessionId, error)
  }
}

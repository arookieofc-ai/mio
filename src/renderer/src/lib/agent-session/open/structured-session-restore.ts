import {
  structuredSessionOpenFailure,
  type StructuredSessionOpenFailure,
  type StructuredSessionOpenInventoryRecheck,
  type StructuredSessionOpenTarget
} from '../../../../../shared/agent-session/view/open-structured-agent-session'
import { unreachableOpenFailure } from '../../../../../shared/agent-session/view/structured-session-open-failure-detail'
import { STRUCTURED_AGENT_SESSION_REVEAL_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { OrchestrationPartyLocationResult } from '../../../../../shared/orchestration/orchestration-caller-status'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../../shared/concurrency/abort-signal-reason'
import { useAppStore } from '@/store/index'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '../../workspace/ownership/worktree-runtime-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import { isRuntimeCompatBlockError } from '@/runtime/rpc/compatibility/runtime-protocol-compat'
import { retireStructuredAgentSessionLaunchCancellationTombstone } from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { structuredAgentSessionFocusOwner } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { waitForStructuredAgentSessionTabRetirement } from '@/runtime/native-chat/tab-retirement/structured-agent-session-host-tab-retirement'
import { clearWebSessionCloseIntentsForSession } from '@/runtime/web-session-tabs-sync/closing/web-session-close-intent'
import { captureWebSessionIntentOwner } from '@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment'

export const STRUCTURED_SESSION_RESTORE_TIMEOUT_MS = 5_000
// Workspace validation can run three 5s scans before publishing the tab.
const LOCAL_REVEAL_TIMEOUT_MS = 20_000

/** Keep distinct remedies: retry unreachable hosts, stop on a confirmed missing record, or update incompatible hosts/adapters. Failure to answer never proves a chat is gone. */
export type StructuredSessionRevealOutcome =
  | StructuredSessionOpenTarget
  | StructuredSessionOpenInventoryRecheck
  | StructuredSessionOpenFailure
  | 'gone'
  | 'host-cannot-open'
  | 'unreachable'

export function callStructuredSessionParty(
  owner: RuntimeClientTarget,
  method: 'orchestration.partyLocation' | 'orchestration.partyOpen',
  address: string,
  messageIds: readonly string[],
  options?: { beforeSend?: () => void; admissionSignal?: AbortSignal }
): Promise<OrchestrationPartyLocationResult> {
  return callRuntimeRpc<OrchestrationPartyLocationResult>(
    owner,
    method,
    { address, ...(messageIds.length ? { messageIds } : {}) },
    { timeoutMs: STRUCTURED_SESSION_RESTORE_TIMEOUT_MS, ...options }
  )
}

function clearStructuredSessionRevealSuppression(
  host: RuntimeClientTarget,
  worktreeId: string,
  sessionId: string
): void {
  retireStructuredAgentSessionLaunchCancellationTombstone(worktreeId, sessionId)
  clearWebSessionCloseIntentsForSession(
    captureWebSessionIntentOwner(structuredAgentSessionFocusOwner(host).environmentId),
    worktreeId,
    sessionId
  )
}

/** Only revealed promises a tab; preserve distinct retry/missing/update outcomes for the other replies. */
export async function revealStructuredSession(target: {
  worktreeId: string
  sessionId: string
  target?: RuntimeClientTarget
  signal?: AbortSignal
  admissionSignal?: AbortSignal
  beforeSend?: () => void
}): Promise<StructuredSessionRevealOutcome> {
  const host =
    target.target ??
    runtimeTargetForOwnerEnvironment(
      runtimeEnvironmentIdOrLocalUnlessTwin(useAppStore.getState(), target.worktreeId)
    )
  // Probe the answering paired host’s build; the local host shares this build and needs no probe.
  if (host.kind === 'environment') {
    let supported: boolean
    try {
      throwIfSignalAborted(target.admissionSignal)
      // Race even cached probe promises: an older unbounded probe must not hold the session’s in-flight guard forever.
      supported = await withStructuredSessionRestoreTimeout(
        runtimeEnvironmentSupportsCapability(
          host.environmentId,
          STRUCTURED_AGENT_SESSION_REVEAL_RUNTIME_CAPABILITY,
          STRUCTURED_SESSION_RESTORE_TIMEOUT_MS,
          target.admissionSignal
        ),
        { signal: target.admissionSignal ?? target.signal }
      )
    } catch (error) {
      // Only a version block proves age; other probe failures say nothing about the chat (as in remote-agent-session-launch).
      return isRuntimeCompatBlockError(error) ? 'host-cannot-open' : unreachableOpenFailure(error)
    }
    if (!supported) {
      return 'host-cannot-open'
    }
  }
  let result: AgentSessionRevealReply | undefined
  const timeoutMs =
    host.kind === 'local' ? LOCAL_REVEAL_TIMEOUT_MS : STRUCTURED_SESSION_RESTORE_TIMEOUT_MS
  try {
    // Let an in-flight close finish on the host first so it cannot retire the tab we are about to reveal.
    const retirement = waitForStructuredAgentSessionTabRetirement(
      host,
      target.worktreeId,
      target.sessionId
    )
    if (retirement) {
      await withStructuredSessionRestoreTimeout(retirement, {
        signal: target.admissionSignal ?? target.signal,
        timeoutMs
      })
    }
    throwIfSignalAborted(target.admissionSignal)
    throwIfSignalAborted(target.signal)
    const guardSend =
      target.beforeSend ?? (target.signal ? () => throwIfSignalAborted(target.signal) : undefined)
    const request = callRuntimeRpc<AgentSessionRevealReply>(
      host,
      'agentSession.reveal',
      { sessionId: target.sessionId },
      {
        timeoutMs,
        admissionSignal: target.admissionSignal,
        beforeSend: () => {
          guardSend?.()
          // Clear close/cancel suppression before the RPC goes out so the host's publish frame is not dropped or re-closed.
          clearStructuredSessionRevealSuppression(host, target.worktreeId, target.sessionId)
        }
      }
    )
    result = await (target.beforeSend
      ? request
      : withStructuredSessionRestoreTimeout(request, { signal: target.signal, timeoutMs }))
  } catch (error) {
    const failure = unreachableOpenFailure(error)
    // Publication may have succeeded even if the reply was lost.
    if (host.kind === 'local' && !target.signal?.aborted && !target.admissionSignal?.aborted) {
      return { recheck: { worktreeId: target.worktreeId, sessionId: target.sessionId }, failure }
    }
    return failure
  }
  if (result?.ok === true) {
    clearStructuredSessionRevealSuppression(host, target.worktreeId, target.sessionId)
    if (result.workspaceId !== target.worktreeId || result.sessionId !== target.sessionId) {
      clearStructuredSessionRevealSuppression(host, result.workspaceId, result.sessionId)
    }
    return { sessionId: result.sessionId, worktreeId: result.workspaceId, agent: result.agent }
  }
  // Distinguish a missing record from an existing record the host cannot open; only the first means gone.
  if (result?.refusal?.code === 'agent_session_workspace_removed') {
    return structuredSessionOpenFailure(result.refusal)
  }
  return result?.refusal?.code === 'agent_session_identity_required'
    ? 'gone'
    : result?.refusal?.code === 'agent_session_operation_unknown'
      ? unreachableOpenFailure(result.refusal)
      : 'host-cannot-open'
}

type AgentSessionRevealReply =
  | { ok: true; sessionId: string; workspaceId: string; agent: string }
  | { ok: false; refusal: { code?: string; message?: string; details?: unknown } }

export type StructuredSessionTabRefreshOptions = {
  sessionId?: string
  minimumReceivedFrame?: number
  signal?: AbortSignal
  current?: () => boolean
}

export async function refreshStructuredSessionTabs(
  worktreeId: string,
  host: RuntimeClientTarget,
  options: StructuredSessionTabRefreshOptions = {}
): Promise<void> {
  if (host.kind === 'local') {
    await withStructuredSessionRestoreTimeout(
      refreshLocalStructuredSessionWorktreeTabs(worktreeId, { reacceptCurrentVersion: true }),
      { signal: options.signal }
    )
    return
  }
  const { sessionId } = options
  if (sessionId) {
    const timeout = new AbortController()
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, timeout.signal])
      : timeout.signal
    await withStructuredSessionRestoreTimeout(
      import('@/runtime/web-session-tabs-sync/inventory/paired-chat-tab-reply').then(
        ({ readPairedChatTab }) =>
          readPairedChatTab({
            environmentId: host.environmentId,
            worktreeId,
            sessionId,
            timeoutMs: STRUCTURED_SESSION_RESTORE_TIMEOUT_MS,
            minimumReceivedFrame: options.minimumReceivedFrame,
            signal: requestSignal,
            current: options.current ?? (() => true)
          })
      ),
      { signal: options.signal, onTimeout: () => timeout.abort() }
    )
    return
  }
  await withStructuredSessionRestoreTimeout(
    import('@/runtime/web-session-tabs-sync/inventory/web-runtime-session-snapshot').then(
      ({ refreshWebRuntimeSessionTabsSnapshot }) =>
        refreshWebRuntimeSessionTabsSnapshot(host.environmentId, worktreeId, {
          acceptCurrentSnapshot: true,
          afterCurrentInFlight: true,
          isCurrent: options.current
        })
    ),
    { signal: options.signal }
  )
}

export async function withStructuredSessionRestoreTimeout<T>(
  promise: Promise<T>,
  options?: { signal?: AbortSignal; onTimeout?: () => void; timeoutMs?: number }
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      waitForPromiseWithSignal(promise, options?.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          options?.onTimeout?.()
          reject(new Error('structured_session_restore_timeout'))
        }, options?.timeoutMs ?? STRUCTURED_SESSION_RESTORE_TIMEOUT_MS)
      })
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

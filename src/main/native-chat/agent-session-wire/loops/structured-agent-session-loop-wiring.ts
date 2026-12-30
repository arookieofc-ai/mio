import { randomUUID } from 'node:crypto'
import { createStructuredAgentSessionOperationId } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { structuredAgentSessionMessageSendMutation } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import { StructuredAgentSessionLoopManager } from './structured-agent-session-loop-manager'

const managersByHost = new WeakMap<StructuredAgentSessionHost, StructuredAgentSessionLoopManager>()

function isClosedRefusal(code: string, reason: string | undefined): boolean {
  return (
    (code === 'agent_session_identity_required' && reason === 'recordMissing') ||
    (code === 'agent_session_operation_invalid' &&
      (reason === 'savedConversationMissing' || reason === 'conversationCleared'))
  )
}

function isBusyRefusal(code: string, reason: string | undefined): boolean {
  return (
    code === 'agent_session_conflict' ||
    (code === 'agent_session_operation_invalid' && reason === 'turnActive')
  )
}

function createManagerForHost(host: StructuredAgentSessionHost): StructuredAgentSessionLoopManager {
  const now = (): number => host.deps.now?.() ?? Date.now()
  const manager = new StructuredAgentSessionLoopManager({
    now,
    isSessionClosed: (sessionId) => host.deps.store.getRecord(sessionId) === null,
    hasOpenSubagents: host.hasOpenSubagents,
    isSessionBusy: async (sessionId) => {
      const published = host.publishedWork(sessionId)
      if (published?.working || published?.actionablePrompts.length) {
        return true
      }
      const current = await host.currentWork(sessionId)
      return current?.working() === true || current?.hasActionablePrompt() === true
    },
    dispatchPrompt: async (sessionId, loop) => {
      const record = host.deps.store.getRecord(sessionId)
      if (!record) {
        return 'closed'
      }
      const mutation = structuredAgentSessionMessageSendMutation({
        sessionId,
        clientOperationId: createStructuredAgentSessionOperationId(randomUUID, now()),
        expectedRuntimeFence: record.lease.runtimeFence ?? null,
        body: {
          kind: 'message',
          role: 'user',
          blocks: [{ type: 'text', text: loop.prompt }]
        }
      })
      const result = await host.send({ callerKey: 'trusted-local:session-loop' }, mutation)
      if (result.ok) {
        return 'sent'
      }
      const reason = result.refusal.details?.reason
      if (isClosedRefusal(result.refusal.code, reason)) {
        return 'closed'
      }
      if (isBusyRefusal(result.refusal.code, reason)) {
        return 'busy'
      }
      return 'failed'
    },
    onError: (sessionId, error) => {
      host.deps.logger.warn('session loop dispatch failed', {
        scope: 'session-loop',
        sessionId,
        error
      })
    }
  })

  host.subscribeStatus({
    id: `session-loops:${randomUUID()}`,
    emit: (event) => {
      if (event.type === 'status') {
        manager.onSessionActivityChanged(event.session.sessionId)
      } else if (event.type === 'end') {
        manager.dispose()
      }
    }
  })

  return manager
}

export function getStructuredSessionLoopManager(
  host: StructuredAgentSessionHost
): StructuredAgentSessionLoopManager {
  let manager = managersByHost.get(host)
  if (!manager) {
    manager = createManagerForHost(host)
    managersByHost.set(host, manager)
  }
  return manager
}

// Child work can settle without a visible status change.
export function notifySessionLoopChildWorkChanged(
  host: StructuredAgentSessionHost,
  sessionId: string
): void {
  managersByHost.get(host)?.onSessionActivityChanged(sessionId)
}

export function clearStructuredSessionLoops(
  host: StructuredAgentSessionHost,
  sessionId: string
): void {
  managersByHost.get(host)?.clearSession(sessionId)
}

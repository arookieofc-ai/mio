import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  AgentStatusClearIpcPayload,
  AgentStatusIpcPayload,
  MigrationUnsupportedPtyEntry
} from '../../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { subscribeRuntimeEnvironment } from '../../../runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { noopUnsubscribe } from '../web-storage'

function fireAndForget(method: string, params?: unknown): void {
  if (!requireActiveEnvironmentOrNull()) {
    return
  }
  void callRuntimeResult(method, params).catch(() => {})
}

function isAgentStatusPayload(value: unknown): value is AgentStatusIpcPayload {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'paneKey' in value &&
    typeof value.paneKey === 'string' &&
    'receivedAt' in value &&
    typeof value.receivedAt === 'number'
  )
}

function isAgentStatusClearPayload(value: unknown): value is AgentStatusClearIpcPayload {
  if (!value || typeof value !== 'object') {
    return false
  }
  return (
    ('paneKey' in value && typeof value.paneKey === 'string') ||
    ('transient' in value && value.transient === true)
  )
}

export function createWebAgentStatusApi(): Pick<PreloadApi, 'agentStatus'> {
  const setListeners = new Set<(payload: AgentStatusIpcPayload) => void>()
  const clearListeners = new Set<(payload: AgentStatusClearIpcPayload) => void>()
  let subscription: { unsubscribe: () => void } | null = null
  let subscribing = false

  const hasListeners = (): boolean => setListeners.size > 0 || clearListeners.size > 0

  const stopIfIdle = (): void => {
    if (!hasListeners() && subscription) {
      const current = subscription
      subscription = null
      current.unsubscribe()
    }
  }

  const ensureSubscription = (): void => {
    if (subscription || subscribing || !hasListeners() || !requireActiveEnvironmentOrNull()) {
      return
    }
    subscribing = true
    void subscribeRuntimeEnvironment(
      { selector: 'active', method: 'agentStatus.subscribe', params: null, timeoutMs: 15_000 },
      {
        onResponse: (response) => {
          if (!response.ok || !response.result || typeof response.result !== 'object') {
            return
          }
          const result = response.result
          if (
            'type' in result &&
            result.type === 'set' &&
            'payload' in result &&
            isAgentStatusPayload(result.payload)
          ) {
            for (const listener of setListeners) {
              listener(result.payload)
            }
          } else if (
            'type' in result &&
            result.type === 'clear' &&
            'payload' in result &&
            isAgentStatusClearPayload(result.payload)
          ) {
            for (const listener of clearListeners) {
              listener(result.payload)
            }
          }
        },
        onClose: () => {
          subscription = null
          if (hasListeners()) {
            setTimeout(ensureSubscription, 1_000)
          }
        },
        onError: () => {
          subscription = null
        }
      }
    )
      .then((handle) => {
        if (!hasListeners()) {
          handle.unsubscribe()
          return
        }
        subscription = handle
      })
      .catch(() => {})
      .finally(() => {
        subscribing = false
      })
  }

  return {
    agentStatus: {
      onSet: (callback) => {
        setListeners.add(callback)
        ensureSubscription()
        return () => {
          setListeners.delete(callback)
          stopIfIdle()
        }
      },
      onClear: (callback) => {
        clearListeners.add(callback)
        ensureSubscription()
        return () => {
          clearListeners.delete(callback)
          stopIfIdle()
        }
      },
      getSnapshot: () =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<AgentStatusIpcPayload[]>('agentStatus.getSnapshot').catch(() => [])
          : Promise.resolve([]),
      inferInterrupt: (request) =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<boolean>('agentStatus.inferInterrupt', request).catch(() => false)
          : Promise.resolve(false),
      inferQuestionAnswered: (request) =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<boolean>('agentStatus.inferQuestionAnswered', request).catch(
              () => false
            )
          : Promise.resolve(false),
      hasVerifiableAgentProcess: (paneKey) =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<boolean>('agentStatus.hasVerifiableAgentProcess', { paneKey }).catch(
              () => false
            )
          : Promise.resolve(false),
      onMigrationUnsupported: () => noopUnsubscribe,
      onMigrationUnsupportedClear: () => noopUnsubscribe,
      onLegacyWorkerTerminalRecovery: () => noopUnsubscribe,
      onRestartOffersChanged: () => noopUnsubscribe,
      hasRestartOffers: () =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<boolean>('agentStatus.hasRestartOffers').catch(() => false)
          : Promise.resolve(false),
      getMigrationUnsupportedSnapshot: () =>
        requireActiveEnvironmentOrNull()
          ? callRuntimeResult<MigrationUnsupportedPtyEntry[]>(
              'agentStatus.getMigrationUnsupportedSnapshot'
            ).catch(() => [])
          : Promise.resolve([]),
      drop: (paneKey) => fireAndForget('agentStatus.drop', { paneKey }),
      dropPersisted: (identity) => fireAndForget('agentStatus.dropPersisted', identity),
      dropPersistedBatch: (identities) =>
        fireAndForget('agentStatus.dropPersistedBatch', { identities: [...identities] }),
      reconcileEndedProcess: (paneKey) =>
        fireAndForget('agentStatus.reconcileEndedProcess', { paneKey }),
      dropByTabPrefix: (tabId) => fireAndForget('agentStatus.dropByTabPrefix', { tabId }),
      retirePaneAuthority: (paneKey, retirementId) =>
        fireAndForget('agentStatus.retirePaneAuthority', {
          paneKey,
          ...(retirementId ? { retirementId } : {})
        }),
      restorePaneAuthority: (paneKey) =>
        fireAndForget('agentStatus.restorePaneAuthority', { paneKey }),
      transferPaneAuthority: (args) => fireAndForget('agentStatus.transferPaneAuthority', args),
      publishListVerdicts: (update) => fireAndForget('agentStatus.publishListVerdicts', { update })
    }
  }
}

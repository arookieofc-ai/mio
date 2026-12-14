import {
  createSessionSearchClient,
  isUnknownSessionSearchMethod,
  unavailableSessionSearchStatus
} from '../../../../../shared/ai-vault/search/ai-vault-search-client'
import { AiVaultSearchStatusSchema } from '../../../../../shared/ai-vault/search/ai-vault-search-contract'
import type { AiVaultSearchStatus } from '../../../../../shared/ai-vault/search/ai-vault-search-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { isTauriNativeHost } from '../../tauri-native-host'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  AiVaultPrepareSessionResumeRequest,
  AiVaultPrepareSessionResumeResult
} from '../../../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import type { AiVaultDeleteSessionArgs } from '../../../../../shared/ai-vault/contracts/ai-vault-session-deletion'
import {
  AI_VAULT_SESSION_HANDOFF_TIMEOUT_MS,
  readAiVaultSessionHandoffResult,
  type AiVaultSessionHandoffArgs
} from '../../../../../shared/ai-vault/contracts/ai-vault-session-handoff'
import type {
  AiVaultSessionTitlesArgs,
  AiVaultSessionTitlesResult
} from '../../../../../shared/ai-vault/contracts/ai-vault-session-title'
import type {
  AiVaultListArgs,
  AiVaultListResult
} from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import {
  ALL_EXECUTION_HOSTS_SCOPE,
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  normalizeExecutionHostScope,
  parseRoutableExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId,
  type ExecutionHostScope
} from '../../../../../shared/execution-host/execution-host'
import {
  isLocalProxyRuntimeEnvironmentId,
  runtimeExecutionOwner
} from '../../../../../shared/execution-host/local-proxy-runtime-environment'

import {
  assertEnvironmentPairing,
  callRuntimeEnvelope,
  callRuntimeResult
} from '../../runtime/client/web-runtime-calls'
import {
  readRuntimeAiVaultDeleteSessionResponse,
  runtimeAiVaultDeleteSessionParams
} from '../../../../../shared/ai-vault/contracts/ai-vault-runtime-session-delete'
import { requireActiveEnvironment } from '../../runtime/client/web-runtime-session'
import { noopUnsubscribe } from '../web-storage'
import { translate } from '@/i18n/i18n'

function pairedSearchTarget(hostId: ExecutionHostScope | undefined): RuntimeClientTarget | null {
  const host = parseRoutableExecutionHostId(hostId)
  if (
    !isTauriNativeHost() ||
    host?.kind !== 'runtime' ||
    isLocalProxyRuntimeEnvironmentId(host.environmentId)
  ) {
    return null
  }
  return { kind: 'environment', environmentId: host.environmentId }
}

async function pairedSearchStatus(
  target: RuntimeClientTarget,
  enabled?: boolean
): Promise<AiVaultSearchStatus> {
  try {
    const status =
      enabled === undefined
        ? await callRuntimeRpc(
            target,
            'aiVault.searchStatus',
            {},
            { background: true, wake: false }
          )
        : await callRuntimeRpc(target, 'aiVault.setSearchEnabled', { enabled })
    return AiVaultSearchStatusSchema.parse(status)
  } catch (error) {
    if (isUnknownSessionSearchMethod(error)) {
      throw new Error('host-too-old', { cause: error })
    }
    throw error
  }
}

export function createWebAiVaultApi(): NonNullable<Partial<PreloadApi>['aiVault']> {
  const search = createSessionSearchClient(
    (method, params) => callRuntimeResult(method, params),
    'relay'
  )
  return {
    searchSessions: (request, executionHostScope) => {
      const target = pairedSearchTarget(executionHostScope)
      if (target) {
        return createSessionSearchClient(
          (method, params) => callRuntimeRpc(target, method, params),
          'runtime'
        ).searchSessions(request)
      }
      return addressesOwnRuntime(executionHostScope)
        ? search.searchSessions(request)
        : Promise.resolve({ kind: 'unavailable', reason: 'no-service' })
    },
    searchStatus: (executionHostScope) => {
      const target = pairedSearchTarget(executionHostScope)
      if (target) {
        return pairedSearchStatus(target)
      }
      return addressesOwnRuntime(executionHostScope)
        ? search.searchStatus()
        : Promise.resolve(unavailableSessionSearchStatus())
    },
    setSearchEnabled: (hostId, enabled) => {
      const target = pairedSearchTarget(hostId)
      return target ? pairedSearchStatus(target, enabled) : Promise.reject(new Error('unsupported'))
    },
    clearSearchIndex: () =>
      Promise.reject(new Error('Clearing Agent Session History is unavailable in the browser.')),
    buildHandoffPack: () => Promise.reject(new Error('unsupported')),
    listSessions: (args?: AiVaultListArgs) => {
      const environment = requireActiveEnvironment()
      const executionHostId = runtimeExecutionOwner(environment.id)
      const requestedScope = normalizeExecutionHostScope(
        args?.executionHostScope ?? executionHostId
      )
      const targetsOwnRuntime =
        requestedScope !== ALL_EXECUTION_HOSTS_SCOPE &&
        matchesOwnRuntimeHost(requestedScope, environment.id)
      if (requestedScope !== ALL_EXECUTION_HOSTS_SCOPE && !targetsOwnRuntime) {
        return Promise.resolve(webAiVaultUnavailableResult(requestedScope))
      }
      const hostPairingRevision = environment.pairingRevision ?? environment.createdAt
      return callRuntimeResult<AiVaultListResult>('aiVault.listSessions', {
        includeAntigravityIdeSessions: args?.includeAntigravityIdeSessions,
        limit: args?.limit,
        unlimited: args?.unlimited,
        force: args?.force,
        ...(targetsOwnRuntime && args?.afterFingerprint !== undefined
          ? { afterFingerprint: args.afterFingerprint }
          : {}),
        scopePaths: args?.scopePaths,
        ...(args?.scopeOnly === true ? { scopeOnly: true } : {}),
        ...(executionHostId === LOCAL_EXECUTION_HOST_ID ? {} : { executionHostId })
      }).then((result) =>
        // Fence later host mutations on these rows to the pairing that listed them.
        result.sessions && executionHostId !== LOCAL_EXECUTION_HOST_ID
          ? {
              ...result,
              sessions: result.sessions.map((session) => ({ ...session, hostPairingRevision }))
            }
          : result
      )
    },
    resolveSessionTitles: (args: AiVaultSessionTitlesArgs) => {
      const environment = requireActiveEnvironment()
      if (
        args.executionHostScope &&
        !matchesOwnRuntimeHost(normalizeExecutionHostScope(args.executionHostScope), environment.id)
      ) {
        return Promise.resolve({ titles: [] })
      }
      return callRuntimeResult<AiVaultSessionTitlesResult>('aiVault.resolveSessionTitles', {
        requests: args.requests
      }).catch(() => ({ titles: [] }))
    },
    // No RPC cancel verb; refreshId drops late results, but the unused scan runs until its timeout.
    cancelListSessions: () => Promise.resolve(),
    prepareSessionResume: (args: AiVaultPrepareSessionResumeRequest) =>
      callRuntimeResult<AiVaultPrepareSessionResumeResult>('aiVault.prepareSessionResume', args),
    // A browser reaches only its own paired runtime; an older one leaves the preview hand-off.
    prepareSessionHandoff: async (args: AiVaultSessionHandoffArgs) => {
      if (!addressesOwnRuntime(args.executionHostId)) {
        return {}
      }
      const result = await callRuntimeResult<unknown>(
        'aiVault.prepareSessionHandoff',
        { agent: args.agent, filePath: args.filePath, sessionId: args.sessionId },
        AI_VAULT_SESSION_HANDOFF_TIMEOUT_MS
      ).catch(() => null)
      return readAiVaultSessionHandoffResult(result)
    },
    // Why: no server-side RPC for subagent transcript listing yet, so report an empty (not erroring) result.
    listSubagentSessions: () => Promise.resolve({ sessions: [], issues: [] }),
    // Why: full first-prompt re-parse is local-FS only; web/runtime falls back to preview text.
    getFirstUserPrompt: () => Promise.resolve({ prompt: null }),
    // A browser can delete only on its own paired runtime, which validates the path itself.
    deleteSession: async (args: AiVaultDeleteSessionArgs) => {
      if (!addressesOwnRuntime(args.executionHostId)) {
        return { outcome: 'rejected', agent: args.agent, reason: 'non-local-host' }
      }
      assertEnvironmentPairing(
        requireActiveEnvironment().id,
        args.expectedEnvironmentPairingRevision
      )
      return readRuntimeAiVaultDeleteSessionResponse(
        await callRuntimeEnvelope('aiVault.deleteSession', runtimeAiVaultDeleteSessionParams(args)),
        args.agent
      )
    },
    onWindowFocused: () => noopUnsubscribe,
    // Why: the runtime RPC has no progress stream, so the panel keeps its plain spinner here.
    getScanProgress: () => Promise.resolve(null),
    onScanProgress: () => noopUnsubscribe
  }
}

function matchesOwnRuntimeHost(
  hostScope: ExecutionHostScope | null,
  environmentId: string
): boolean {
  if (!hostScope || hostScope === ALL_EXECUTION_HOSTS_SCOPE) {
    return false
  }
  return (
    hostScope === toRuntimeExecutionHostId(environmentId) ||
    hostScope === runtimeExecutionOwner(environmentId)
  )
}

// Malformed scopes must not become everything; all is a desktop merge and cannot address this browser’s runtime.
function addressesOwnRuntime(executionHostScope: ExecutionHostScope | undefined): boolean {
  const environmentId = requireActiveEnvironment().id
  return (
    executionHostScope === undefined ||
    matchesOwnRuntimeHost(normalizeExecutionHostId(executionHostScope), environmentId)
  )
}

export function webAiVaultUnavailableResult(executionHostId: ExecutionHostId): AiVaultListResult {
  return {
    sessions: [],
    issues: [
      {
        executionHostId,
        agent: 'codex',
        path: executionHostId,
        message: translate(
          'auto.web.webPreloadApi.aiVaultUnavailableForHost',
          'Agent Session History is not available for this execution host.'
        )
      }
    ],
    scannedAt: new Date().toISOString()
  }
}

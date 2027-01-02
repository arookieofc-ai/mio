import {
  createSessionSearchClient,
  unavailableSessionSearchStatus
} from '../../../../../shared/ai-vault/search/ai-vault-search-client'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { pairedSearchStatus } from './paired-ai-vault-search-status'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { pairingEnvironmentId } from '../../../../../shared/remote-runtime/relay/relayed-wsl-host-id'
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
import { buildWebAiVaultHandoffPack } from './web-ai-vault-handoff-pack'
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

function tauriRuntimeTarget(
  hostId: string | null | undefined
): Extract<RuntimeClientTarget, { kind: 'environment' }> | null {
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

/** A poll never wakes a host; a person's list may. A poll wins over a wake. */
function runtimeListIntent(args: AiVaultListArgs | undefined): {
  background?: boolean
  wake?: boolean
} {
  if (args?.background === true) {
    return { background: true, wake: false }
  }
  return args?.wake === true ? { wake: true } : {}
}

export function createWebAiVaultApi(): NonNullable<Partial<PreloadApi>['aiVault']> {
  const search = createSessionSearchClient(
    (method, params) => callRuntimeResult(method, params),
    'relay'
  )
  return {
    searchSessions: (request, executionHostScope) => {
      const target = tauriRuntimeTarget(executionHostScope)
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
      const target = tauriRuntimeTarget(executionHostScope)
      if (target) {
        return pairedSearchStatus(target)
      }
      return addressesOwnRuntime(executionHostScope)
        ? search.searchStatus()
        : Promise.resolve(unavailableSessionSearchStatus())
    },
    setSearchEnabled: (hostId, enabled) => {
      const target = tauriRuntimeTarget(hostId)
      return target ? pairedSearchStatus(target, enabled) : Promise.reject(new Error('unsupported'))
    },
    clearSearchIndex: () =>
      isTauriNativeHost()
        ? Promise.resolve()
        : Promise.reject(
            new Error('Clearing Agent Session History is unavailable in the browser.')
          ),
    buildHandoffPack: (args) =>
      buildWebAiVaultHandoffPack(
        args,
        tauriRuntimeTarget(args.executionHostId),
        addressesOwnRuntime(args.executionHostId)
      ),
    listSessions: async (args?: AiVaultListArgs) => {
      const environment = requireActiveEnvironment()
      const ownHost = runtimeExecutionOwner(environment.id)
      const scope = normalizeExecutionHostScope(args?.executionHostScope ?? ownHost)
      const target = tauriRuntimeTarget(scope)
      if (
        !target &&
        scope !== ALL_EXECUTION_HOSTS_SCOPE &&
        !matchesOwnRuntimeHost(scope, environment.id)
      ) {
        return webAiVaultUnavailableResult(scope)
      }
      const executionHostId = target ? runtimeExecutionOwner(target.environmentId) : ownHost
      const params = {
        includeAntigravityIdeSessions: args?.includeAntigravityIdeSessions,
        limit: args?.limit,
        unlimited: args?.unlimited,
        force: args?.force,
        ...(scope !== ALL_EXECUTION_HOSTS_SCOPE && args?.afterFingerprint !== undefined
          ? { afterFingerprint: args.afterFingerprint }
          : {}),
        scopePaths: args?.scopePaths,
        ...(args?.scopeOnly === true ? { scopeOnly: true } : {}),
        ...(executionHostId === LOCAL_EXECUTION_HOST_ID ? {} : { executionHostId })
      }
      // Pin later deletions to the pairing that supplied these rows.
      const hostPairingRevision = target
        ? getRuntimeEnvironmentRevision(pairingEnvironmentId(target.environmentId))
        : (environment.pairingRevision ?? environment.createdAt)
      const result = target
        ? await callRuntimeRpc<AiVaultListResult>(
            target,
            'aiVault.listSessions',
            params,
            runtimeListIntent(args)
          )
        : await callRuntimeResult<AiVaultListResult>('aiVault.listSessions', params)
      if (
        executionHostId === LOCAL_EXECUTION_HOST_ID ||
        hostPairingRevision === undefined ||
        !result.sessions
      ) {
        return result
      }
      return {
        ...result,
        sessions: result.sessions.map((session) => ({ ...session, hostPairingRevision }))
      }
    },
    resolveSessionTitles: (args: AiVaultSessionTitlesArgs) => {
      const target = tauriRuntimeTarget(args.executionHostScope)
      if (target) {
        return callRuntimeRpc<AiVaultSessionTitlesResult>(
          target,
          'aiVault.resolveSessionTitles',
          { requests: args.requests },
          // Tab titles sync on their own: a poll, never a use or wake of an idle host.
          { background: true, wake: false }
        ).catch(() => ({ titles: [] }))
      }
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
    prepareSessionResume: (args: AiVaultPrepareSessionResumeRequest) => {
      const target = tauriRuntimeTarget(args.executionHostId)
      return target
        ? callRuntimeRpc<AiVaultPrepareSessionResumeResult>(
            target,
            'aiVault.prepareSessionResume',
            args,
            // Only a person resumes a session: it may start a host Mio stopped idle.
            { wake: true }
          )
        : callRuntimeResult<AiVaultPrepareSessionResumeResult>('aiVault.prepareSessionResume', args)
    },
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
    deleteSession: async (args: AiVaultDeleteSessionArgs) => {
      const target = tauriRuntimeTarget(args.executionHostId)
      if (target) {
        try {
          return readRuntimeAiVaultDeleteSessionResponse(
            await callRuntimeRpcResponse<unknown>(
              target,
              'aiVault.deleteSession',
              runtimeAiVaultDeleteSessionParams(args),
              {
                wake: true,
                expectedEnvironmentPairingRevision: args.expectedEnvironmentPairingRevision
              }
            ),
            args.agent
          )
        } catch (error) {
          if (error instanceof RuntimeRpcCallError) {
            return readRuntimeAiVaultDeleteSessionResponse(error.response, args.agent)
          }
          throw error
        }
      }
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

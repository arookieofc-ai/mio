import type { RpcMethodName } from '../../../../../shared/rpc-contract/rpc-params-catalog.generated'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type { MiniMaxCredentialsStatus } from '../../../../../shared/agent-accounts/usage-credentials/minimax-credentials-status'
import type { ZcodePlanCredentialsStatus } from '../../../../../shared/agent-accounts/usage-credentials/zcode-plan-sites'
import { hasRuntimeRpcErrorCode } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'

const CREDENTIALS_TIMEOUT_MS = 15_000

const MINIMAX_NOT_CONFIGURED: MiniMaxCredentialsStatus = {
  configured: false,
  cookieConfigured: false,
  apiKeyConfigured: false,
  cookieProtection: null,
  apiKeyProtection: null
}

const ZCODE_NOT_CONFIGURED: ZcodePlanCredentialsStatus = {
  detailsUnavailable: true,
  apiKeyConfigured: false,
  zcodeCliConfigured: false,
  apiKeyProtection: null
}

const OPENCODE_GO_NOT_CONFIGURED = { apiKeyConfigured: false }

function apiKeyCredentials<Status>(
  provider: 'minimax' | 'zcodePlan' | 'opencodeGo',
  fallback: Status
) {
  function call(
    method: Extract<RpcMethodName, `accounts.${string}`>,
    params: { apiKey: string } | null
  ) {
    return callRuntimeResult<Status>(method, params, CREDENTIALS_TIMEOUT_MS)
  }

  return {
    getStatus: async () => {
      if (!requireActiveEnvironmentOrNull()) {
        return fallback
      }
      try {
        return await call(`accounts.${provider}CredentialsStatus`, null)
      } catch (error) {
        if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
          return fallback
        }
        throw error
      }
    },
    saveApiKey: (apiKey: string) => call(`accounts.${provider}SaveApiKey`, { apiKey }),
    clearApiKey: () => call(`accounts.${provider}ClearApiKey`, null)
  }
}

export function createMiniMaxCredentialsApi(): NonNullable<
  Partial<PreloadApi>['minimaxCredentials']
> {
  const { getStatus, saveApiKey, clearApiKey } = apiKeyCredentials(
    'minimax',
    MINIMAX_NOT_CONFIGURED
  )
  return {
    getStatus,
    saveCookie: (cookie) =>
      callRuntimeResult<MiniMaxCredentialsStatus>(
        'accounts.minimaxSaveSessionCookie',
        { cookie },
        CREDENTIALS_TIMEOUT_MS
      ),
    clearCookie: () =>
      callRuntimeResult<MiniMaxCredentialsStatus>(
        'accounts.minimaxClearSessionCookie',
        null,
        CREDENTIALS_TIMEOUT_MS
      ),
    saveApiKey,
    clearApiKey
  }
}

export function createZcodePlanCredentialsApi(): PreloadApi['zcodePlanCredentials'] {
  return apiKeyCredentials('zcodePlan', ZCODE_NOT_CONFIGURED)
}

export function createOpenCodeGoCredentialsApi(): PreloadApi['opencodeGoCredentials'] {
  return apiKeyCredentials('opencodeGo', OPENCODE_GO_NOT_CONFIGURED)
}

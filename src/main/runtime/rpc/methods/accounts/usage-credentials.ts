import { accountsAdminMethod, workspaceMethod } from '../method-by-permission'
import {
  UsageCredentialApiKeyParams,
  UsageCredentialSessionCookieParams
} from '../../../../../shared/rpc-contract/accounts/usage-credentials-params'
import {
  assertMiniMaxCredentialOpensHere,
  clearMiniMaxApiKeyCredential,
  clearMiniMaxSessionCookieCredential,
  getMiniMaxCredentialsStatus,
  saveMiniMaxApiKeyCredential,
  saveMiniMaxSessionCookieCredential
} from '../../../../minimax/minimax-credential-commands'
import {
  assertZcodePlanApiKeyOpensHere,
  clearZcodePlanApiKeyCredential,
  getZcodePlanCredentialsStatus,
  saveZcodePlanApiKeyCredential
} from '../../../../zcode/zcode-plan-credential-commands'
import {
  clearOpenCodeGoApiKey,
  hasOpenCodeGoApiKey,
  openCodeGoApiKeyEnvelopeFile,
  saveOpenCodeGoApiKey
} from '../../../../opencode/accounts/opencode-go-api-key-store'
import {
  refuseCredentialSealedElsewhere,
  savedCredentialUnreadable
} from '../../../../credentials/saved-credential-readability'
import { refreshAfterCredentialChange } from '../../../../ipc/accounts/credential-change-rate-limit-refresh'

// Host pollers own these keys; replies expose presence/protection only. Hosts without pollers refuse calls (including WSL).
// Never overwrite keys sealed by another Mio app; forgetting them is allowed.
export const USAGE_CREDENTIAL_METHODS = [
  workspaceMethod('accounts.minimaxCredentialsStatus', null, async (_, { runtime }) => {
    runtime.requireUsageRateLimits()
    return getMiniMaxCredentialsStatus()
  }),
  accountsAdminMethod(
    'accounts.minimaxSaveApiKey',
    UsageCredentialApiKeyParams,
    async ({ apiKey }, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      await assertMiniMaxCredentialOpensHere('apiKey')
      return saveMiniMaxApiKeyCredential(rateLimits, apiKey)
    }
  ),
  accountsAdminMethod('accounts.minimaxClearApiKey', null, async (_, { runtime }) => {
    const rateLimits = runtime.requireUsageRateLimits()
    return clearMiniMaxApiKeyCredential(rateLimits)
  }),
  accountsAdminMethod(
    'accounts.minimaxSaveSessionCookie',
    UsageCredentialSessionCookieParams,
    async ({ cookie }, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      await assertMiniMaxCredentialOpensHere('cookie')
      return saveMiniMaxSessionCookieCredential(rateLimits, cookie)
    }
  ),
  accountsAdminMethod('accounts.minimaxClearSessionCookie', null, async (_, { runtime }) => {
    const rateLimits = runtime.requireUsageRateLimits()
    return clearMiniMaxSessionCookieCredential(rateLimits)
  }),
  workspaceMethod('accounts.zcodePlanCredentialsStatus', null, async (_, { runtime }) => {
    runtime.requireUsageRateLimits()
    return getZcodePlanCredentialsStatus()
  }),
  accountsAdminMethod(
    'accounts.zcodePlanSaveApiKey',
    UsageCredentialApiKeyParams,
    async ({ apiKey }, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      await assertZcodePlanApiKeyOpensHere()
      return saveZcodePlanApiKeyCredential(rateLimits, apiKey)
    }
  ),
  accountsAdminMethod('accounts.zcodePlanClearApiKey', null, async (_, { runtime }) => {
    const rateLimits = runtime.requireUsageRateLimits()
    return clearZcodePlanApiKeyCredential(rateLimits)
  }),
  workspaceMethod('accounts.opencodeGoCredentialsStatus', null, async (_, { runtime }) => {
    runtime.requireUsageRateLimits()
    return { apiKeyConfigured: await hasOpenCodeGoApiKey() }
  }),
  accountsAdminMethod(
    'accounts.opencodeGoSaveApiKey',
    UsageCredentialApiKeyParams,
    async ({ apiKey }, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      if (
        (await savedCredentialUnreadable(openCodeGoApiKeyEnvelopeFile())) === 'sealed-elsewhere'
      ) {
        refuseCredentialSealedElsewhere('OpenCode Go API key')
      }
      await saveOpenCodeGoApiKey(apiKey)
      refreshAfterCredentialChange(
        rateLimits,
        (service) => service.invalidateOpenCodeGoCredentialState(),
        '[opencode-go] failed to trigger rate-limit refresh after save:'
      )
      return { apiKeyConfigured: await hasOpenCodeGoApiKey() }
    }
  ),
  accountsAdminMethod('accounts.opencodeGoClearApiKey', null, async (_, { runtime }) => {
    const rateLimits = runtime.requireUsageRateLimits()
    await clearOpenCodeGoApiKey()
    refreshAfterCredentialChange(
      rateLimits,
      (service) => service.invalidateOpenCodeGoCredentialState({ apiKeyCleared: true }),
      '[opencode-go] failed to trigger rate-limit refresh after clear:'
    )
    return { apiKeyConfigured: await hasOpenCodeGoApiKey() }
  })
] as const

import { accountsAdminMethod, workspaceMethod } from '../../method-by-permission'
import { BitbucketConnectParams } from '../../../../../../shared/rpc-contract/source-control/bitbucket-params'
import {
  connectBitbucket,
  disconnectBitbucket,
  getBitbucketConnectionStatus
} from '../../../../../bitbucket/credential-connection'
import { _resetPreflightCache } from '../../../../../preflight/agent-detection'
import { assertIntegrationCredentialCaller } from '../../../callers/integration-credential-caller'

const CREDENTIAL_WRITE_REFUSAL =
  'Change Bitbucket credentials in Settings > Integrations or with the Mio CLI on this host.'

// Why on the host: its preflight and Bitbucket client read ~/.mio/bitbucket-credential.* there.
export const BITBUCKET_METHODS = [
  accountsAdminMethod('bitbucket.connect', BitbucketConnectParams, async (params, ctx) => {
    assertIntegrationCredentialCaller(ctx, CREDENTIAL_WRITE_REFUSAL)
    const result = await connectBitbucket(params)
    if (result.ok) {
      // Refresh cached source-control preflight so the card shows connected without a restart.
      _resetPreflightCache()
    }
    return result
  }),
  accountsAdminMethod('bitbucket.disconnect', null, async (_, ctx) => {
    assertIntegrationCredentialCaller(ctx, CREDENTIAL_WRITE_REFUSAL)
    await disconnectBitbucket()
    _resetPreflightCache()
    return { ok: true as const }
  }),
  // Metadata only: status never decrypts the secret or returns it.
  workspaceMethod('bitbucket.status', null, async () => getBitbucketConnectionStatus())
]

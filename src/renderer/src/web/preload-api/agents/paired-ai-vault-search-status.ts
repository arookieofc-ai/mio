import { isUnknownSessionSearchMethod } from '../../../../../shared/ai-vault/search/ai-vault-search-client'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { AiVaultSearchStatusSchema } from '../../../../../shared/ai-vault/search/ai-vault-search-contract'
import type { AiVaultSearchStatus } from '../../../../../shared/ai-vault/search/ai-vault-search-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export async function pairedSearchStatus(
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

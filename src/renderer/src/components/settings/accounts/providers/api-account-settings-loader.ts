import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { OpenCodeProviderSettings } from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'

export async function loadApiAccountSettings({
  target,
  provider,
  accountId,
  timeoutMs,
  onLoaded,
  onError,
  onSettled
}: {
  target: RuntimeClientTarget
  provider: 'claude' | 'codex'
  accountId: string
  timeoutMs: number
  onLoaded: (settings: OpenCodeProviderSettings) => void
  onError: () => void
  onSettled: () => void
}): Promise<void> {
  try {
    const settings = await callRuntimeRpc<OpenCodeProviderSettings>(
      target,
      'accounts.apiProviderGet',
      { provider, accountId },
      { timeoutMs }
    )
    onLoaded(settings)
  } catch {
    onError()
  } finally {
    onSettled()
  }
}

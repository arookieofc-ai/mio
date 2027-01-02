import type {
  AiVaultHandoffPackArgs,
  AiVaultHandoffPackResult
} from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'

export async function buildWebAiVaultHandoffPack(
  args: AiVaultHandoffPackArgs,
  target: Extract<RuntimeClientTarget, { kind: 'environment' }> | null,
  addressesOwnRuntime: boolean
): Promise<AiVaultHandoffPackResult> {
  const params = {
    agent: args.agent,
    filePath: args.filePath,
    ...(args.mode ? { mode: args.mode } : {}),
    ...(args.maxMessages !== undefined ? { maxMessages: args.maxMessages } : {}),
    ...(args.maxChars !== undefined ? { maxChars: args.maxChars } : {})
  }
  if (target) {
    return callRuntimeRpc<AiVaultHandoffPackResult>(
      target,
      'aiVault.buildHandoffPack',
      params
    ).catch(() => ({ text: null }))
  }
  if (!addressesOwnRuntime) {
    return { text: null }
  }
  return callRuntimeResult<AiVaultHandoffPackResult>(
    'aiVault.buildHandoffPack',
    params,
    30_000
  ).catch(() => ({ text: null }))
}

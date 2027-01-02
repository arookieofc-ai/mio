import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import { aiVaultResumePreparationSchema } from './mobile-ai-vault-resume-reply-schema'

// Legacy resume reads unsupported-method refusals raw to fall back to shared home.
export const aiVaultResumePreparationRun = deferredRpc.requireResultOrThrowMessage({
  name: 'aiVault.prepare-session-resume',
  method: 'aiVault.prepareSessionResume',
  read: rpcResultVariant('ai-vault-resume-preparation', aiVaultResumePreparationSchema)
})

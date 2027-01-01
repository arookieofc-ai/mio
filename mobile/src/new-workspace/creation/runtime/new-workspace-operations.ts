import * as z from 'zod'
import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import {
  newWorkspaceRepoHooksSchema,
  newWorkspaceUiTrustSchema
} from './new-workspace-reply-schema'

// Reuse tasks workspace-create operations for SSH connect/state and agent detection; same flow and acceptance policy.

// Drawer repo.hooks only decorates defaults, so refusal skips; Tasks setup path must throw before deciding whether to run.
// Incompatible replies raise RpcIncompatibleReplyError, caught into same default details as prior property-read failure.
export const newWorkspaceSetupHooksRead = deferredRpc.successOrSkip({
  name: 'repo.drawer-setup-hooks-or-skip',
  method: 'repo.hooks',
  read: rpcResultVariant('repo-hooks', newWorkspaceRepoHooksSchema)
})

/** Saves the repo's hook settings; the create reads its setup startup policy from them. */
export const newWorkspaceRepoHookSettingsWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.update-hook-settings',
  method: 'repo.update',
  read: rpcResultVariant('repo-updated', z.unknown())
})

/** Persisted UI state, read for the trusted-hooks record only. A refused read trusts nothing. */
export const newWorkspaceUiStateRead = deferredRpc.successOrSkip({
  name: 'ui.new-workspace-trust-or-skip',
  method: 'ui.get',
  read: rpcResultVariant('optional-ui-member', newWorkspaceUiTrustSchema)
})

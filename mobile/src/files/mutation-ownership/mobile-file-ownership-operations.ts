import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  fileOwnershipSshStateSchema,
  fileOwnershipWorktreeSchema
} from './file-ownership-reply-schema'

// All ownership reads must succeed before a write: refusal or malformed replies abort with a named error rather than risking the wrong host.

// Reuse the Tasks runtime-status operation; this gate needs the same fields.

export const fileOwnershipWorktreeRead = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.file-mutation-owner',
  method: 'worktree.show',
  read: rpcResultVariant('worktree-summary', fileOwnershipWorktreeSchema)
})

export const fileOwnershipSshStateRead = deferredRpc.requireResultOrThrowMessage({
  name: 'ssh.file-mutation-owner-state',
  method: 'ssh.getState',
  read: rpcResultVariant('ssh-connection-state', fileOwnershipSshStateSchema)
})

export type MobileFileOwnershipRpcSender = Parameters<typeof fileOwnershipWorktreeRead.request>[0]

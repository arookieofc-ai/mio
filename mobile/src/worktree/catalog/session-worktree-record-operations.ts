import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { sessionWorktreeRecordSchema } from './session-worktree-record-reply-schema'

// Read the whole worktree for notes and live title; unlike mutation readers, absent records need no error or wrong-host fallback.
export const sessionWorktreeRecordRead = deferredRpc.successOrSkip({
  name: 'worktree.show-record-or-skip',
  method: 'worktree.show',
  read: rpcResultVariant('worktree-record', sessionWorktreeRecordSchema)
})

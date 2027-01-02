import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import { sessionWorktreeRecordSchema } from '../../../worktree/catalog/session-worktree-record-reply-schema'

// Preserve host refusal text for optimistic rollback; the reply's record carries the host's merged notes.
export const sessionWorktreeNotesWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.set-review-notes',
  method: 'worktree.set',
  // Acceptance stays as before; an unreadable record only means no merged notes to show.
  read: rpcResultVariant('worktree-notes-written', sessionWorktreeRecordSchema.catch(undefined))
})

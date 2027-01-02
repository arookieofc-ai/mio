import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { fileTapOpenedSchema } from './mobile-file-tap-reply-schema'

// Best-effort taps skip refused opens; explicit Changes-screen opens instead show the host error.
export const fileTapOpenRun = deferredRpc.successOrSkip({
  name: 'files.open-tapped-file-or-skip',
  method: 'files.open',
  read: rpcResultVariant('tapped-file-opened', fileTapOpenedSchema)
})

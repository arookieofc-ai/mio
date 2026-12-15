import type { CodexAppServerConnection } from '../codex-app-server-connection-types'
import type { CodexSharedServerFrame } from './codex-shared-server-frames'

const NO_OWNER_ERROR_CODE = -32000

export function refuseUnownedCodexFrame(
  connection: CodexAppServerConnection | null,
  closed: boolean,
  frame: CodexSharedServerFrame
): void {
  if (frame.kind !== 'request' || closed) {
    return
  }
  connection?.respondWithError(
    frame.request.id,
    NO_OWNER_ERROR_CODE,
    'no Mio chat holds this thread'
  )
}

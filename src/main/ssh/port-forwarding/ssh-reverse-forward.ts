import type { SshConnection } from '../connection/ssh-connection'
import { createSshOperationAbortError } from '../connection/ssh-exec-options'
import { openSystemSshReverseForward } from '../system-transport/forwarding/system-ssh-reverse-forward'
import { openSsh2ReverseForward } from './ssh2-reverse-forward'

export async function openSshReverseForward(
  conn: SshConnection,
  localPort: number,
  signal?: AbortSignal
): Promise<{ remotePort: number; close: () => void; closed: Promise<void> }> {
  if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) {
    throw new Error(`Invalid local port for SSH reverse forward: ${String(localPort)}`)
  }
  if (signal?.aborted) {
    throw createSshOperationAbortError()
  }
  if (conn.isDisposed()) {
    throw new Error('SSH connection is not established')
  }
  const client = conn.getClient()
  if (client) {
    return openSsh2ReverseForward(conn, client, localPort, signal)
  }
  if (conn.usesSystemSshTransport()) {
    return openSystemSshReverseForward(conn, localPort, signal)
  }
  throw new Error('SSH connection is not established')
}

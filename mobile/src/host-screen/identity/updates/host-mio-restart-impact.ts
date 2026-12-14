import type { RemoteServerUpdateRestartImpact } from '../../../../../src/shared/remote-runtime/host-catalog/remote-server-update'
import type { RpcClientContextValue } from '../../../transport/connection/rpc-client-context-contract'
import type { HostMioRestartImpact } from './host-mio-update'
import { updaterRestartImpactRead } from './host-mio-update-operations'
import { connectedClient, STATUS_READ_TIMEOUT_MS } from './host-mio-update-transport'

/** What a restart of the computer would stop, as it says now; unknown when it can't say. */
export async function readHostMioRestartImpact(
  connections: RpcClientContextValue,
  hostId: string
): Promise<Exclude<HostMioRestartImpact, { state: 'loading' }>> {
  try {
    const client = connectedClient(connections, hostId)
    const impact = updaterRestartImpactRead.interpret(
      await updaterRestartImpactRead.request(client, undefined, {
        timeoutMs: STATUS_READ_TIMEOUT_MS
      })
    )
    return { state: 'ready', impact }
  } catch {
    return { state: 'unknown' }
  }
}

// Chats and SSH terminals are listed one by one; in-process terminals only as a count.
function namedKeys(impact: RemoteServerUpdateRestartImpact): string[] {
  return [
    ...impact.chats.map((chat) => `chat:${chat.sessionId}`),
    ...(impact.plainSshTerminals ?? []).map((terminal) => `ssh:${terminal.targetId}`)
  ]
}

/** True when everything `next` would stop was already on the confirm the user accepted. */
export function restartImpactShown(
  shown: HostMioRestartImpact | null,
  next: Exclude<HostMioRestartImpact, { state: 'loading' }>
): boolean {
  // An unknown confirm already warned that what Mio runs itself stops.
  if (shown?.state === 'unknown') {
    return true
  }
  if (shown?.state !== 'ready' || next.state !== 'ready') {
    return false
  }
  const listed = new Set(namedKeys(shown.impact))
  return (
    namedKeys(next.impact).every((key) => listed.has(key)) &&
    next.impact.terminalPtyIds.length <= shown.impact.terminalPtyIds.length
  )
}

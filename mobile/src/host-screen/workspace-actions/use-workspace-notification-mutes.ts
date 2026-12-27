import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConnectionState } from '../../transport/connection/connection-state'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  workspaceNotificationMuteSet,
  workspaceNotificationMutesRead,
  workspaceNotificationMutesWrite
} from './workspace-row-menu-operations'

type Mutes = Readonly<Record<string, boolean>>

async function readMutes(client: RpcClient): Promise<Mutes | null> {
  const outcome = workspaceNotificationMutesRead.interpret(
    await workspaceNotificationMutesRead.request(client)
  )
  if (!outcome.accepted) {
    throw new Error('notification mutes read refused')
  }
  return outcome.value
}

/** The paired desktop's per-workspace notification mutes, the map its own row menu toggles. Null: a
 *  desktop too old to keep them (or not read yet), so the phone offers no Mute. */
export function useWorkspaceNotificationMutes(args: {
  client: RpcClient | null
  connState: ConnectionState
  /** Read each time a row menu opens, for the label. */
  menuOpen: boolean
  onError: (message: string, retry?: () => void) => void
}) {
  const { client, connState, menuOpen, onError } = args
  // Kept with the client it was read from, so another host's map is never shown.
  const [read, setRead] = useState<{ client: RpcClient; mutes: Mutes | null } | null>(null)
  const mutes = read && read.client === client ? read.mutes : null
  const [readError, setReadError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const clientRef = useRef<RpcClient | null>(client)
  // Each toggle reads then replaces the whole map, so toggles run one after another.
  const queueRef = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    clientRef.current = client
  }, [client])

  const retryRead = useCallback(async (): Promise<void> => {
    if (!client || connState !== 'connected') {
      return
    }
    const requestedClient = client
    setReadError(null)
    setRead((current) => (current?.client === requestedClient ? null : current))
    setReading(true)
    try {
      const value = await readMutes(requestedClient)
      if (clientRef.current === requestedClient) {
        setRead({ client: requestedClient, mutes: value })
      }
    } catch {
      if (clientRef.current === requestedClient) {
        setRead(null)
        setReadError('Could not load notification settings. Try again.')
      }
    } finally {
      if (clientRef.current === requestedClient) {
        setReading(false)
      }
    }
  }, [client, connState])

  useEffect(() => {
    if (menuOpen) {
      void retryRead()
    }
  }, [menuOpen, retryRead])

  const setMuted = useCallback(
    (worktreeId: string, muted: boolean) => {
      if (!client) {
        return
      }
      const requestedClient = client
      // Prefer the host's atomic per-worktree mute RPC so concurrent toggles on desktop are never overwritten.
      const operation = queueRef.current.then(async () => {
        if (clientRef.current !== requestedClient) {
          return
        }
        const atomicReply = await workspaceNotificationMuteSet.request(requestedClient, {
          worktreeId,
          muted
        })
        if (clientRef.current !== requestedClient) {
          return
        }
        const atomic = workspaceNotificationMuteSet.interpret(atomicReply)
        if (atomic.accepted) {
          if (atomic.value) {
            setRead({ client: requestedClient, mutes: atomic.value })
          }
          return
        }
        // Fall back to read-modify-write only on older hosts that lack or refuse ui.setWorkspaceNotificationMuted.
        if (
          atomicReply.ok ||
          !isMobileMethodUnavailableError(atomicReply.error.code, atomicReply.error.message)
        ) {
          throw new Error('notification mute write refused')
        }
        const fresh = await readMutes(requestedClient)
        if (clientRef.current !== requestedClient) {
          return
        }
        if (!fresh) {
          return
        }
        // As desktop: only a mute is kept; unmuting drops the key.
        const next = { ...fresh }
        if (muted) {
          next[worktreeId] = true
        } else {
          delete next[worktreeId]
        }
        const reply = await workspaceNotificationMutesWrite.request(requestedClient, {
          notificationsMutedByWorktree: next
        })
        if (!workspaceNotificationMutesWrite.interpret(reply).accepted) {
          throw new Error('notification mutes write refused')
        }
        if (clientRef.current === requestedClient) {
          setRead({ client: requestedClient, mutes: next })
        }
      })
      queueRef.current = operation.catch(() => {})
      void operation.catch(() => {
        if (clientRef.current === requestedClient) {
          onError('Could not update notification settings. Try again.', () =>
            setMuted(worktreeId, muted)
          )
        }
      })
    },
    [client, onError]
  )

  return { mutes, readError, reading, retryRead, setMuted }
}

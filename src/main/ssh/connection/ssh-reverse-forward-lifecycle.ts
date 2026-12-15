import type { SshConnection } from './ssh-connection'

const cleanupsByConnection = new WeakMap<SshConnection, Set<() => void>>()

export function trackSshReverseForward(conn: SshConnection, cleanup: () => void): () => void {
  let cleanups = cleanupsByConnection.get(conn)
  if (!cleanups) {
    cleanups = new Set()
    cleanupsByConnection.set(conn, cleanups)
  }
  cleanups.add(cleanup)
  return () => {
    const current = cleanupsByConnection.get(conn)
    if (!current) {
      return
    }
    current.delete(cleanup)
    if (current.size === 0) {
      cleanupsByConnection.delete(conn)
    }
  }
}

export function closeSshReverseForwards(conn: SshConnection): void {
  const cleanups = cleanupsByConnection.get(conn)
  if (!cleanups) {
    return
  }
  cleanupsByConnection.delete(conn)
  for (const cleanup of cleanups) {
    cleanup()
  }
}

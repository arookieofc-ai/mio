import AsyncStorage from '@react-native-async-storage/async-storage'
import { createConnectionLogStore } from './connection-log-buffer'
import type { ConnectionLogEntry } from './connection-log-types'

const STORAGE_PREFIX = 'mio.mobile.connection-log.v1.'
const clientSessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const sessionStartedHosts = new Set<string>()

export const connectionLogStore = createConnectionLogStore(200, {
  async load(hostId) {
    const raw = await AsyncStorage.getItem(storageKey(hostId))
    if (!raw) {
      return []
    }
    try {
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.filter(isConnectionLogEntry) : []
    } catch {
      return []
    }
  },
  save(hostId, entries) {
    return AsyncStorage.setItem(storageKey(hostId), JSON.stringify(entries))
  }
})

export async function discardConnectionLogs(hostId: string): Promise<void> {
  sessionStartedHosts.delete(hostId)
  await connectionLogStore.discard(hostId)
}

export function recordConnectionRevival(
  hostId: string,
  reason: 'app-resume' | 'network-change'
): void {
  const now = Date.now()
  connectionLogStore.append(hostId, {
    id: `revival-${reason}-${now}`,
    ts: now,
    level: 'info',
    code: reason === 'app-resume' ? 'app-resumed' : 'network-changed',
    message: reason === 'app-resume' ? 'App returned to foreground' : 'Network changed',
    detail: 'Connection recovery notified'
  })
}

export function recordConnectionClientSessionStart(hostId: string): void {
  if (sessionStartedHosts.has(hostId)) {
    return
  }
  sessionStartedHosts.add(hostId)
  const now = Date.now()
  connectionLogStore.append(hostId, {
    id: `client-session-${clientSessionId}-${now}`,
    ts: now,
    level: 'info',
    code: 'client-session-started',
    message: 'Mobile client session started'
  })
}

function storageKey(hostId: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(hostId)}`
}

function isConnectionLogEntry(value: unknown): value is ConnectionLogEntry {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    !('ts' in value) ||
    !('level' in value) ||
    !('message' in value)
  ) {
    return false
  }
  const detail = 'detail' in value ? value.detail : undefined
  return (
    typeof value.id === 'string' &&
    typeof value.ts === 'number' &&
    Number.isFinite(value.ts) &&
    (value.level === 'info' ||
      value.level === 'success' ||
      value.level === 'warn' ||
      value.level === 'error') &&
    typeof value.message === 'string' &&
    (detail === undefined || typeof detail === 'string')
  )
}

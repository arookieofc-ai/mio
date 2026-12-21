import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  AgendaItem,
  AgendaSource,
  AgendaSourceStatus
} from '../../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { syncAgendaCalendar } from './agenda-calendar-sync'
import { syncAgendaGitHub } from './agenda-github-sync'
import { syncAgendaGitLab } from './agenda-gitlab-sync'

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000
const RESUME_STALE_THRESHOLD_MS = 2 * 60 * 1000

type RemoteAgendaSource = Exclude<AgendaSource, 'local'>

export type AgendaRemoteSnapshot = {
  itemsBySource: Record<RemoteAgendaSource, AgendaItem[]>
  statusBySource: Record<RemoteAgendaSource, AgendaSourceStatus>
  lastSyncedAt: number | null
}

function initialStatus(source: RemoteAgendaSource): AgendaSourceStatus {
  return { source, status: 'idle', itemCount: 0, lastSyncedAt: null }
}

// Survives page switches so returning to Today & Todos renders cached items immediately without blanking.
let cachedSnapshot: AgendaRemoteSnapshot = {
  itemsBySource: {
    github: [],
    gitlab: [],
    calendar: []
  },
  statusBySource: {
    github: initialStatus('github'),
    gitlab: initialStatus('gitlab'),
    calendar: initialStatus('calendar')
  },
  lastSyncedAt: null
}

async function runSyncBatch(
  runSource: (source: RemoteAgendaSource) => Promise<void>,
  onFinish: () => void
): Promise<void> {
  try {
    await Promise.allSettled([runSource('github'), runSource('gitlab'), runSource('calendar')])
  } finally {
    onFinish()
  }
}

function startAgendaAutoSync(runSync: () => Promise<void>): () => void {
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const clearScheduled = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const scheduleNext = (): void => {
    if (disposed || document.visibilityState === 'hidden') {
      return
    }
    clearScheduled()
    timer = setTimeout(() => {
      timer = null
      if (disposed || document.visibilityState === 'hidden') {
        return
      }
      void runSync().finally(scheduleNext)
    }, AUTO_SYNC_INTERVAL_MS)
  }

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      clearScheduled()
      return
    }
    const last = cachedSnapshot.lastSyncedAt ?? 0
    if (Date.now() - last >= RESUME_STALE_THRESHOLD_MS) {
      void runSync().finally(scheduleNext)
    } else {
      scheduleNext()
    }
  }

  void runSync().finally(scheduleNext)
  document.addEventListener('visibilitychange', handleVisibilityChange)

  return () => {
    disposed = true
    clearScheduled()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
}

export function useAgendaSync(options: { repos: readonly Repo[]; glabInstalled: boolean }): {
  snapshot: AgendaRemoteSnapshot
  syncing: boolean
  refreshAll: (opts?: { force?: boolean }) => void
  refreshSource: (source: RemoteAgendaSource) => void
  removeRemoteItem: (itemId: string, source: RemoteAgendaSource) => void
} {
  const { repos, glabInstalled } = options
  const [snapshot, setSnapshot] = useState<AgendaRemoteSnapshot>(() => cachedSnapshot)
  const [syncing, setSyncing] = useState(false)
  const reposRef = useRef(repos)
  const glabInstalledRef = useRef(glabInstalled)
  useLayoutEffect(() => {
    reposRef.current = repos
    glabInstalledRef.current = glabInstalled
  }, [repos, glabInstalled])

  const inFlightRef = useRef(false)
  const generationRef = useRef(0)

  const commitSnapshot = useCallback(
    (updater: (current: AgendaRemoteSnapshot) => AgendaRemoteSnapshot) => {
      const next = updater(cachedSnapshot)
      cachedSnapshot = next
      setSnapshot(next)
    },
    []
  )

  const runSourceSync = useCallback(
    async (source: RemoteAgendaSource, force: boolean, generation: number): Promise<void> => {
      commitSnapshot((current) => ({
        ...current,
        statusBySource: {
          ...current.statusBySource,
          [source]: { ...current.statusBySource[source], status: 'syncing' }
        }
      }))

      const result =
        source === 'github'
          ? await syncAgendaGitHub({ repos: reposRef.current, noCache: force })
          : source === 'gitlab'
            ? await syncAgendaGitLab({
                repos: reposRef.current,
                glabInstalled: glabInstalledRef.current
              })
            : await syncAgendaCalendar(new Date())

      if (generation !== generationRef.current) {
        return
      }

      commitSnapshot((current) => ({
        itemsBySource: {
          ...current.itemsBySource,
          [source]: result.items
        },
        statusBySource: {
          ...current.statusBySource,
          [source]: result.status
        },
        lastSyncedAt: Date.now()
      }))
    },
    [commitSnapshot]
  )

  const runAllSync = useCallback(
    async (force: boolean): Promise<void> => {
      if (inFlightRef.current && !force) {
        return
      }
      inFlightRef.current = true
      const generation = ++generationRef.current
      setSyncing(true)
      await runSyncBatch(
        (source) => runSourceSync(source, force, generation),
        () => {
          if (generation === generationRef.current) {
            inFlightRef.current = false
            setSyncing(false)
          }
        }
      )
    },
    [runSourceSync]
  )

  const refreshAll = useCallback(
    (opts?: { force?: boolean }) => {
      void runAllSync(Boolean(opts?.force))
    },
    [runAllSync]
  )

  const refreshSource = useCallback(
    (source: RemoteAgendaSource) => {
      void runSourceSync(source, true, generationRef.current)
    },
    [runSourceSync]
  )

  const removeRemoteItem = useCallback(
    (itemId: string, source: RemoteAgendaSource) => {
      commitSnapshot((current) => {
        const nextItems = current.itemsBySource[source].filter((item) => item.id !== itemId)
        return {
          ...current,
          itemsBySource: {
            ...current.itemsBySource,
            [source]: nextItems
          },
          statusBySource: {
            ...current.statusBySource,
            [source]: {
              ...current.statusBySource[source],
              itemCount: nextItems.length
            }
          }
        }
      })
    },
    [commitSnapshot]
  )

  useEffect(() => startAgendaAutoSync(() => runAllSync(false)), [runAllSync])

  return {
    snapshot,
    syncing,
    refreshAll,
    refreshSource,
    removeRemoteItem
  }
}

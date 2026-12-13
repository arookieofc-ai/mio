import type { OrchestrationDb } from '../db/orchestration-db'
import { readWorkerDock, workerDockSession } from './worker-dock-read'
import type { WorkerDockSnapshot } from '../../../../shared/orchestration/dock/worker-dock'
type Producer = {
  listeners: Map<(value: WorkerDockSnapshot) => void, boolean>
  snapshot: WorkerDockSnapshot
  detailed: boolean
  upgrade: () => void
  close: () => void
}
const producers = new WeakMap<OrchestrationDb, Map<string, Producer>>()

type ActivitySource = {
  refresh: () => number | null
  subscribe: (wake: () => void) => () => void
}

function removeProducer(
  sources: Map<string, Producer> | undefined,
  key: string,
  held: Producer
): void {
  if (sources?.get(key) === held) {
    sources.delete(key)
  }
}

function disposeListener(
  sources: Map<string, Producer>,
  key: string,
  held: Producer,
  emit: (value: WorkerDockSnapshot) => void
): void {
  if (!held.listeners.delete(emit)) {
    return
  }
  if (!held.listeners.size) {
    held.close()
    removeProducer(sources, key, held)
  } else if (held.detailed && ![...held.listeners.values()].some(Boolean)) {
    held.detailed = false
    held.snapshot = { ...held.snapshot, rows: [] }
  }
}

/** Visible source consumers share one read; folded consumers request no row details. */
export function subscribeWorkerDock(
  db: OrchestrationDb,
  party: string,
  emit: (value: WorkerDockSnapshot) => void,
  activity?: ActivitySource,
  includeRows = true,
  currentOnly = false
): () => void {
  const source = workerDockSession(party)
  const key = currentOnly ? `current:${party}` : party
  let sources = producers.get(db)
  if (!sources) {
    sources = new Map()
    producers.set(db, sources)
  }
  let producer = sources.get(key)
  if (!producer) {
    let held: Producer
    let closed = false
    let expiry: ReturnType<typeof setTimeout> | undefined
    let aging: ReturnType<typeof setTimeout> | undefined
    let unwatchActivity: (() => void) | undefined
    let unwatchDb: (() => void) | undefined
    let unwatchClose: (() => void) | undefined
    let seen = 0
    let queued = false
    let activityChanged = false
    const close = () => {
      if (closed) {
        return
      }
      closed = true
      clearTimeout(expiry)
      clearTimeout(aging)
      expiry = aging = undefined
      unwatchActivity?.()
      unwatchDb?.()
      unwatchClose?.()
      unwatchActivity = unwatchDb = unwatchClose = undefined
    }
    const refresh = () => {
      clearTimeout(expiry)
      expiry = undefined
      const deadline = closed ? null : activity?.refresh()
      if (deadline) {
        expiry = setTimeout(
          () => {
            if (closed) {
              return
            }
            activityChanged = true
            schedule()
          },
          Math.max(1, deadline - Date.now() + 1)
        )
        expiry.unref?.()
      }
    }
    const publish = () => {
      for (const listener of Array.from(held.listeners.keys())) {
        const rows = closed ? undefined : held.listeners.get(listener)
        if (rows === undefined) {
          continue
        }
        try {
          listener(rows ? held.snapshot : { ...held.snapshot, rows: [] })
        } catch (error) {
          console.warn('[orchestration] a worker dock stream listener threw', error)
        }
      }
    }
    // Schedule the nearest expiry so idle sources need no periodic reads.
    function armAging(snapshot: WorkerDockSnapshot = held.snapshot) {
      clearTimeout(aging)
      aging = undefined
      if (closed || snapshot.nextExpiry === undefined) {
        return
      }
      aging = setTimeout(
        () => {
          if (closed) {
            return
          }
          db.workerDockSources.invalidate(source, false)
          schedule()
        },
        Math.max(1, snapshot.nextExpiry - Date.now())
      )
      aging.unref?.()
    }
    const watchActivity = () => {
      if (closed) {
        return
      }
      const live =
        held.snapshot.hasUnverifiedWorkers ||
        held.snapshot.identities.some(
          // An unsettled stopped row is an exited worker whose chat can be continued.
          (row) =>
            !['failed', 'unexpected', 'saving'].includes(row.state) ||
            (row.state === 'unexpected' && !row.settlement)
        )
      if (live && !unwatchActivity) {
        unwatchActivity = activity?.subscribe(() => {
          if (closed) {
            return
          }
          activityChanged = true
          schedule()
        })
      } else if (!live && unwatchActivity) {
        unwatchActivity()
        unwatchActivity = undefined
      }
    }
    function schedule() {
      if (closed || queued) {
        return
      }
      queued = true
      queueMicrotask(() => {
        queued = false
        if (closed || !held.listeners.size) {
          return
        }
        try {
          if (activityChanged) {
            activityChanged = false
            refresh()
          }
          const version = db.workerDockSources.version(source)
          if (version === seen && !held.snapshot.unavailable) {
            return
          }
          const next = readWorkerDock(db, {
            party,
            direction: 'around',
            includeRows: held.detailed,
            currentOnly
          })
          seen = version
          armAging(next)
          if (JSON.stringify(next) !== JSON.stringify(held.snapshot)) {
            held.snapshot = next
            watchActivity()
            publish()
          }
        } catch {
          if (closed || !held.listeners.size) {
            return
          }
          clearTimeout(expiry)
          expiry = setTimeout(schedule, 5000)
          expiry.unref?.()
          held.snapshot = { ...held.snapshot, unavailable: true }
          publish()
        }
      })
    }
    try {
      refresh()
      held = {
        listeners: new Map(),
        detailed: includeRows,
        snapshot: readWorkerDock(db, { party, direction: 'around', includeRows, currentOnly }),
        upgrade: () => {
          const next = readWorkerDock(db, {
            party,
            direction: 'around',
            includeRows: true,
            currentOnly
          })
          if (closed) {
            return
          }
          held.snapshot = next
          held.detailed = true
          seen = db.workerDockSources.version(source)
          armAging()
          publish()
        },
        close
      }
      seen = db.workerDockSources.version(source)
      armAging()
      watchActivity()
      unwatchDb = db.crewChanges.subscribe(() => {
        if (closed) {
          return
        }
        if (db.workerDockSources.version(source) !== seen) {
          activityChanged = true
          schedule()
        }
      })
      unwatchClose = db.onClose(() => {
        close()
        removeProducer(producers.get(db), key, held)
      })
      sources.set(key, held)
    } catch (error) {
      close()
      throw error
    }
    producer = held
  }
  const held = producer
  held.listeners.set(emit, includeRows)
  try {
    if (includeRows && !held.detailed) {
      held.upgrade()
    } else {
      emit(includeRows ? held.snapshot : { ...held.snapshot, rows: [] })
    }
  } catch (error) {
    disposeListener(sources, key, held, emit)
    throw error
  }
  return () => disposeListener(sources, key, held, emit)
}

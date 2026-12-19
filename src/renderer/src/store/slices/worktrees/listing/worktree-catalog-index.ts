import type { Worktree } from '../../../../../../shared/worktree/types'
import type { AppState } from '../../../types'
import {
  collectWorktreeCatalogRows,
  getWorktreeLocationIndex,
  shareWorktreeLocations,
  worktreeLocations,
  type WorktreeLocation
} from '@/lib/workspace/ownership/worktree-catalog-locations'

export type WorktreePathKey = { readonly kind: 'worktree-paths' }

type WorktreeSnapshot = {
  allWorktrees: Worktree[]
  worktreeMap: ReadonlyMap<string, Worktree> | undefined
  pathKey?: WorktreePathKey
  slots?: Uint32Array
  liveCount?: number
  consumed: boolean
}

const EMPTY_WORKTREES: Worktree[] = []

// Why: Zustand reruns selectors on every write, so identity projections need
// cross-render caching without pinning replaced store snapshots in memory.
const worktreeSnapshotCache = new WeakMap<AppState['worktreesByRepo'], WorktreeSnapshot>()
const rowsById = new WeakMap<AppState['worktreesByRepo'], Map<string, Worktree[]>>()
type Rows = readonly Worktree[]
const singleReplacements = new WeakMap<Rows, WeakMap<Rows, number>>()
type WorktreeLocations = ReturnType<typeof getWorktreeLocationIndex>
type IndexedLocation = NonNullable<ReturnType<WorktreeLocations['get']>>

class IndexedWorktreeMap implements ReadonlyMap<string, Worktree> {
  constructor(
    private readonly rows: readonly Worktree[],
    private readonly locations: WorktreeLocations,
    private readonly slots: Uint32Array | undefined
  ) {}

  get size(): number {
    return this.locations.size
  }

  private firstRow(location: IndexedLocation): Worktree {
    const { ordinal } = Array.isArray(location) ? location[0]! : location
    return this.rows[this.slots?.[ordinal] ?? ordinal]!
  }

  private *firstRows(): MapIterator<Worktree> {
    for (const location of this.locations.values()) {
      yield this.firstRow(location)
    }
  }

  get(id: string): Worktree | undefined {
    const location = this.locations.get(id)
    return location === undefined ? undefined : this.firstRow(location)
  }

  has(id: string): boolean {
    return this.locations.has(id)
  }

  keys(): MapIterator<string> {
    return this.locations.keys()
  }

  values(): MapIterator<Worktree> {
    return this.slots ? this.firstRows() : this.rows.values()
  }

  *entries(): MapIterator<[string, Worktree]> {
    for (const row of this.values()) {
      yield [row.id, row]
    }
  }

  [Symbol.iterator](): MapIterator<[string, Worktree]> {
    return this.entries()
  }

  forEach(
    callbackfn: (value: Worktree, key: string, map: ReadonlyMap<string, Worktree>) => void,
    thisArg?: unknown
  ): void {
    for (const row of this.values()) {
      callbackfn.call(thisArg, row, row.id, this)
    }
  }
}

export function getSingleWorktreeReplacementIndex(
  previous: Rows,
  current: Rows
): number | undefined {
  return singleReplacements.get(current)?.get(previous)
}

function compactHostDuplicates(
  rows: Worktree[],
  locations: ReturnType<typeof getWorktreeLocationIndex>
): Uint32Array {
  const slots = new Uint32Array(rows.length)
  for (const matches of locations.values()) {
    if (!Array.isArray(matches)) {
      continue
    }
    const first = matches[0].ordinal
    const firstHost = rows[first].hostId ?? ''
    let extraHosts: Map<string, number> | undefined
    for (let offset = 1; offset < matches.length; offset++) {
      const ordinal = matches[offset].ordinal
      const host = rows[ordinal].hostId ?? ''
      if (host === firstHost) {
        slots[ordinal] = first + 1
      } else if (matches.length > 2) {
        extraHosts ??= new Map()
        const prior = extraHosts.get(host)
        if (prior === undefined) {
          extraHosts.set(host, ordinal)
        } else {
          slots[ordinal] = prior + 1
        }
      }
    }
  }
  let size = 0
  for (let ordinal = 0; ordinal < rows.length; ordinal++) {
    const prior = slots[ordinal] - 1
    const slot = prior < 0 ? size++ : slots[prior]
    slots[ordinal] = slot
    rows[slot] = rows[ordinal]
  }
  rows.length = size
  return slots
}

function getWorktreeSnapshot(
  worktreesByRepo: AppState['worktreesByRepo'],
  consume = true
): WorktreeSnapshot {
  const cachedSnapshot = worktreeSnapshotCache.get(worktreesByRepo)
  if (cachedSnapshot) {
    cachedSnapshot.consumed ||= consume
    return cachedSnapshot
  }

  // Deduplicate same-host create/fetch races in place (last wins) while retaining cross-host collisions (STA-4343).
  const { locations, allWorktrees } = collectWorktreeCatalogRows(worktreesByRepo)
  const slots =
    locations.size === allWorktrees.length
      ? undefined
      : compactHostDuplicates(allWorktrees, locations)
  const snapshot = { allWorktrees, worktreeMap: undefined, slots, consumed: consume }
  worktreeSnapshotCache.set(worktreesByRepo, snapshot)
  return snapshot
}

export function carryWorktreeSnapshot(
  previous: AppState['worktreesByRepo'],
  next: AppState['worktreesByRepo'],
  changes: readonly { worktreeId: string }[]
): void {
  const snapshot = worktreeSnapshotCache.get(previous)
  if (!snapshot || next === previous) {
    return
  }
  if (!shareWorktreeLocations(previous, next)) {
    return
  }
  const locations = getWorktreeLocationIndex(previous)
  const { slots } = snapshot
  let { liveCount } = snapshot
  const single =
    snapshot.consumed && changes.length === 1 ? locations.get(changes[0].worktreeId) : undefined
  const bucketRows = !slots && single && !Array.isArray(single) ? next[single.bucket] : undefined
  const shared = bucketRows?.length === snapshot.allWorktrees.length
  const allWorktrees = shared
    ? bucketRows
    : snapshot.consumed
      ? snapshot.allWorktrees.slice()
      : snapshot.allWorktrees
  const priorRows = shared ? snapshot.allWorktrees : allWorktrees
  if (!snapshot.consumed) {
    worktreeSnapshotCache.delete(previous)
    singleReplacements.delete(allWorktrees)
  }
  function replace({ ordinal, bucket, position }: WorktreeLocation): number {
    const index = slots?.[ordinal] ?? ordinal
    const row = next[bucket][position]
    if (liveCount !== undefined) {
      liveCount += Number(!row.isArchived) - Number(!priorRows[index].isArchived)
    }
    if (!shared) {
      allWorktrees[index] = row
    }
    return index
  }
  for (const change of changes) {
    const location = single ?? locations.get(change.worktreeId)
    if (Array.isArray(location)) {
      for (const entry of location) {
        replace(entry)
      }
    } else if (location) {
      const index = replace(location)
      if (snapshot.consumed && changes.length === 1) {
        singleReplacements.set(allWorktrees, new WeakMap([[snapshot.allWorktrees, index]]))
      }
    }
  }
  worktreeSnapshotCache.set(next, {
    allWorktrees,
    worktreeMap: undefined,
    slots,
    pathKey: snapshot.pathKey,
    liveCount,
    consumed: shared
  })
}

export function getIndexedLiveWorktreeCount(worktreesByRepo: AppState['worktreesByRepo']): number {
  const snapshot = getWorktreeSnapshot(worktreesByRepo, false)
  return (snapshot.liveCount ??= snapshot.allWorktrees.reduce(
    (count, row) => count + Number(!row.isArchived),
    0
  ))
}

export function getIndexedWorktreePaths(worktreesByRepo: AppState['worktreesByRepo']) {
  const snapshot = getWorktreeSnapshot(worktreesByRepo)
  snapshot.pathKey ??= { kind: 'worktree-paths' }
  return { rows: snapshot.allWorktrees, pathKey: snapshot.pathKey }
}

export function getIndexedAllWorktrees(worktreesByRepo: AppState['worktreesByRepo']): Worktree[] {
  return getWorktreeSnapshot(worktreesByRepo).allWorktrees
}

/** Legacy bare-ID view cannot prove ownership amid collisions; destructive paths need explicit WorktreeRemovalTarget hosts and getIndexedWorktreesById. */
export function getIndexedWorktreeMap(
  worktreesByRepo: AppState['worktreesByRepo']
): ReadonlyMap<string, Worktree> {
  const snapshot = getWorktreeSnapshot(worktreesByRepo)
  if (snapshot.worktreeMap) {
    return snapshot.worktreeMap
  }
  const { allWorktrees: rows, slots } = snapshot
  const locations = getWorktreeLocationIndex(worktreesByRepo)
  const view: ReadonlyMap<string, Worktree> = new IndexedWorktreeMap(rows, locations, slots)
  snapshot.worktreeMap = view
  return view
}

/** Every host's row for one id, in `worktreesByRepo` order. */
export function getIndexedWorktreesById(
  worktreesByRepo: AppState['worktreesByRepo'],
  worktreeId: string
): Worktree[] {
  let index = rowsById.get(worktreesByRepo)
  const cached = index?.get(worktreeId)
  if (cached) {
    return cached
  }
  const snapshot = worktreeSnapshotCache.get(worktreesByRepo)
  let rows: Worktree[]
  if (snapshot?.worktreeMap && !snapshot.slots) {
    const single = snapshot.worktreeMap.get(worktreeId)
    if (!single) {
      return EMPTY_WORKTREES
    }
    rows = [single]
  } else {
    const locations = worktreeLocations(worktreesByRepo, worktreeId)
    if (!locations) {
      return EMPTY_WORKTREES
    }
    if (Array.isArray(locations)) {
      const byHost = new Map<string, Worktree>()
      for (const { bucket, position } of locations) {
        const row = worktreesByRepo[bucket][position]
        byHost.set(row.hostId ?? '', row)
      }
      rows = [...byHost.values()]
    } else {
      rows = [worktreesByRepo[locations.bucket][locations.position]]
    }
  }
  if (!index) {
    index = new Map()
    rowsById.set(worktreesByRepo, index)
  }
  index.set(worktreeId, rows)
  return rows
}

export function getIndexedWorktreeById(
  worktreesByRepo: AppState['worktreesByRepo'],
  worktreeId: string
): Worktree | undefined {
  const snapshot = worktreeSnapshotCache.get(worktreesByRepo)
  if (snapshot?.worktreeMap) {
    return snapshot.worktreeMap.get(worktreeId)
  }
  const locations = worktreeLocations(worktreesByRepo, worktreeId)
  if (!locations) {
    return undefined
  }
  if (!Array.isArray(locations)) {
    return worktreesByRepo[locations.bucket][locations.position]
  }
  return getIndexedWorktreesById(worktreesByRepo, worktreeId)[0]
}

const hasAnyWorktreesCache = new WeakMap<AppState['worktreesByRepo'], boolean>()

export function getCachedHasAnyWorktrees(worktreesByRepo: AppState['worktreesByRepo']): boolean {
  const cached = hasAnyWorktreesCache.get(worktreesByRepo)
  if (cached !== undefined) {
    return cached
  }

  // Cache always-mounted scanner lookup by slice identity to avoid global rescans on unrelated writes.
  let hasWorktrees = false
  for (const repoId in worktreesByRepo) {
    if (Object.hasOwn(worktreesByRepo, repoId) && worktreesByRepo[repoId].length > 0) {
      hasWorktrees = true
      break
    }
  }
  hasAnyWorktreesCache.set(worktreesByRepo, hasWorktrees)
  return hasWorktrees
}

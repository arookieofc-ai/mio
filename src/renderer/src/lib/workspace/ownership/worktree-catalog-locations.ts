import type { Worktree } from '../../../../../shared/worktree/types'
import {
  copyCatalogForReplacement,
  withCatalogEntry
} from '../../catalog-reconciliation/catalog-record-reconciliation'
import {
  carryWorktreeOwnerToken,
  hasWorktreeOwnerToken,
  sameWorktreeRowOwner
} from './worktree-owner-rows-token'

export type WorktreeOwnerRecord = Pick<
  Worktree,
  'id' | 'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId'
>
type ListedRow = WorktreeOwnerRecord & { path?: string }
type Listing = readonly ListedRow[] | { worktrees: readonly ListedRow[] }
type Catalog = Readonly<Record<string, Listing>>
export type WorktreeLocation = {
  readonly bucket: string
  readonly position: number
  readonly ordinal: number
}
type Locations = WorktreeLocation | WorktreeLocation[]

export type ResolvedWorktreeOwnerEntry<Row extends WorktreeOwnerRecord> = {
  kind: 'resolved'
  owner: Row
  bucket: string
  position: number
}

export type CatalogIndex<Row extends WorktreeOwnerRecord = WorktreeOwnerRecord> = {
  locations: ReadonlyMap<string, Locations>
  readonly rowsByOrdinal?: readonly Row[]
  owners?: ResolvedWorktreeOwnerEntry<Row>[]
  firstSingleMatch?: { ordinal: number; rows: readonly WorktreeOwnerRecord[] }
  singleMatches?: (readonly WorktreeOwnerRecord[])[]
  matches?: Map<string, readonly WorktreeOwnerRecord[]>
}

const indexesByCatalog = new WeakMap<Catalog, CatalogIndex>()

export function hasWorktreeCatalogIndex(catalog: Catalog): boolean {
  return indexesByCatalog.has(catalog)
}

function listingRows(listing: Listing): readonly ListedRow[] {
  return 'worktrees' in listing ? listing.worktrees : listing
}

function indexWorktreeLocations(
  catalog: Catalog,
  rowsByOrdinal?: WorktreeOwnerRecord[],
  buckets = Object.keys(catalog)
) {
  const index = new Map<string, Locations>()
  let ordinal = 0
  for (const bucket of buckets) {
    const rows = listingRows(catalog[bucket])
    for (let position = 0; position < rows.length; position++) {
      const row = rows[position]
      rowsByOrdinal?.push(row)
      const matches = index.get(row.id)
      const location = { bucket, position, ordinal: ordinal++ }
      if (Array.isArray(matches)) {
        matches.push(location)
      } else {
        index.set(row.id, matches ? [matches, location] : location)
      }
    }
  }
  return index
}

export function collectWorktreeCatalogRows(catalog: Readonly<Record<string, readonly Worktree[]>>) {
  if (hasWorktreeCatalogIndex(catalog)) {
    const { locations, rowsByOrdinal } = getWorktreeCatalogIndex(catalog)
    return { locations, allWorktrees: rowsByOrdinal?.slice() ?? Object.values(catalog).flat() }
  }
  const allWorktrees: Worktree[] = []
  const locations = indexWorktreeLocations(catalog, allWorktrees)
  indexesByCatalog.set(catalog, { locations })
  return { locations, allWorktrees }
}

export function getWorktreeCatalogIndex<Row extends WorktreeOwnerRecord>(
  catalog: Readonly<Record<string, readonly Row[]>>,
  includeRows?: boolean
): CatalogIndex<Row>
export function getWorktreeCatalogIndex(catalog: Catalog, includeRows?: boolean): CatalogIndex
export function getWorktreeCatalogIndex(catalog: Catalog, includeRows = false): CatalogIndex {
  let cached = indexesByCatalog.get(catalog)
  if (!cached) {
    const buckets = Object.keys(catalog)
    const only = includeRows && buckets.length === 1 ? catalog[buckets[0]] : undefined
    const sharedRows = only && !('worktrees' in only) ? only : undefined
    const rows: WorktreeOwnerRecord[] | undefined = includeRows && !sharedRows ? [] : undefined
    cached = {
      locations: indexWorktreeLocations(catalog, rows, buckets),
      rowsByOrdinal: sharedRows ?? rows
    }
    indexesByCatalog.set(catalog, cached)
  }
  return cached
}

export function getWorktreeLocationIndex(catalog: Catalog): ReadonlyMap<string, Locations> {
  return getWorktreeCatalogIndex(catalog).locations
}

export function reuseDetectedWorktreeLocations(
  visible: Readonly<Record<string, readonly ListedRow[]>>,
  detected: Readonly<Record<string, { worktrees: readonly ListedRow[] }>>
): void {
  if (indexesByCatalog.has(detected)) {
    return
  }
  const index = indexesByCatalog.get(visible)
  if (!index) {
    return
  }
  const buckets = Object.keys(visible)
  const listings = Object.keys(detected)
  if (buckets.length !== listings.length) {
    return
  }
  for (let offset = 0; offset < buckets.length; offset++) {
    const bucket = buckets[offset]
    if (
      listings[offset] !== bucket ||
      visible[bucket].length !== detected[bucket].worktrees.length
    ) {
      return
    }
  }
  for (const bucket of buckets) {
    const rows = visible[bucket]
    const other = detected[bucket].worktrees
    for (let position = 0; position < rows.length; position++) {
      if (rows[position].id !== other[position].id) {
        return
      }
    }
  }
  indexesByCatalog.set(detected, { locations: index.locations })
}

export function shareWorktreeLocations(previous: Catalog, current: Catalog): boolean {
  const locations = indexesByCatalog.get(previous)?.locations
  return (
    previous === current ||
    (locations !== undefined && indexesByCatalog.get(current)?.locations === locations)
  )
}

export function worktreeLocations(catalog: Catalog, id: string): Locations | undefined {
  return getWorktreeLocationIndex(catalog).get(id)
}

function sameWorktreeLocation(row: ListedRow, next: ListedRow): boolean {
  return row.path === next.path && sameWorktreeRowOwner(row, next)
}

export function withIndexedWorktreeListing<Bucket extends Listing>(
  catalog: Record<string, Bucket>,
  repoId: string,
  listing: Bucket
): Record<string, Bucket> {
  const next = withCatalogEntry(catalog, repoId, listing)
  const index = indexesByCatalog.get(catalog)
  if (
    (!index && !hasWorktreeOwnerToken(catalog)) ||
    !Object.prototype.propertyIsEnumerable.call(catalog, repoId)
  ) {
    return next
  }
  const before = listingRows(catalog[repoId])
  const after = listingRows(listing)
  if (
    before.length === after.length &&
    before.every((row, position) => {
      const updated = after[position]
      return row === updated || sameWorktreeLocation(row, updated)
    })
  ) {
    if (index) {
      indexesByCatalog.set(next, { locations: index.locations })
    }
    carryWorktreeOwnerToken(catalog, next)
  }
  return next
}

export function updateIndexedWorktreeRows<
  Bucket extends Listing,
  Row extends ListedRow,
  Change extends { worktreeId: string }
>(
  catalog: Record<string, Bucket>,
  changes: readonly Change[],
  read: (bucket: Bucket) => Row[],
  replace: (bucket: Bucket, rows: Row[]) => Bucket,
  apply: (row: Row, change: Change, bucket: string) => Row
): Record<string, Bucket> {
  let next = catalog
  let indexed = catalog
  for (const change of changes) {
    const locations = worktreeLocations(indexed, change.worktreeId)
    if (!locations) {
      continue
    }
    for (const { bucket, position } of Array.isArray(locations) ? locations : [locations]) {
      const current = next[bucket]
      const rows = read(current)
      const row = rows[position]
      const replacement = apply(row, change, bucket)
      if (replacement === row) {
        continue
      }
      if (next === catalog) {
        next = copyCatalogForReplacement(catalog)
      }
      if (current === catalog[bucket]) {
        const copy = rows.slice()
        copy[position] = replacement
        next[bucket] = replace(current, copy)
      } else {
        rows[position] = replacement
      }
      if (!sameWorktreeLocation(row, replacement)) {
        indexed = next
        indexesByCatalog.delete(next)
      }
    }
  }
  if (next !== catalog && indexed === catalog) {
    indexesByCatalog.set(next, {
      locations: getWorktreeLocationIndex(catalog)
    })
    carryWorktreeOwnerToken(catalog, next)
  }
  return next
}

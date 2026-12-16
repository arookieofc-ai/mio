import {
  buildCatalogOwnerIndex,
  sameWorktreeOwner,
  worktreeOwnerMatchesHost
} from './workspace-catalog-owner-index'
import {
  getWorktreeCatalogIndex,
  worktreeLocations,
  type CatalogIndex,
  type ResolvedWorktreeOwnerEntry,
  type WorktreeLocation,
  type WorktreeOwnerRecord
} from './worktree-catalog-locations'

import './repo-owner-index'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

type DetectedWorktreeListing = { worktrees: readonly WorktreeOwnerRecord[] }
type FolderWorkspaceOwnerRecord = Pick<
  FolderWorkspace,
  'id' | 'projectGroupId' | 'connectionId' | 'executionHostId' | 'diffComments'
>
type ProjectGroupOwnerRecord = Pick<ProjectGroup, 'id' | 'connectionId' | 'executionHostId'>

type VisibleCatalog<Row extends WorktreeOwnerRecord = WorktreeOwnerRecord> = Record<
  string,
  readonly Row[]
>
type DetectedCatalog = Record<string, DetectedWorktreeListing>

// Immutable-slice indexes avoid rescans on unrelated writes inside retained selectors and interaction paths.
const folderWorkspaceOwnerIndexCache = new WeakMap<
  readonly FolderWorkspaceOwnerRecord[],
  ReadonlyMap<string, IndexedFolderWorkspaceOwnerResolution>
>()
const projectGroupOwnerIndexCache = new WeakMap<
  readonly ProjectGroupOwnerRecord[],
  ReadonlyMap<string, IndexedProjectGroupOwnerResolution>
>()

const NO_DETECTED_WORKTREES: readonly WorktreeOwnerRecord[] = []

type IndexedFolderWorkspaceOwnerResolution =
  | { kind: 'resolved'; owner: FolderWorkspaceOwnerRecord }
  | { kind: 'missing' }
  | { kind: 'ambiguous' }

type IndexedProjectGroupOwnerResolution =
  | { kind: 'resolved'; owner: ProjectGroupOwnerRecord }
  | { kind: 'missing' }
  | { kind: 'ambiguous' }

export function findIndexedWorktreeOwner(
  worktreesByRepo: Record<string, readonly WorktreeOwnerRecord[]> | undefined,
  worktreeId: string
): WorktreeOwnerRecord | null {
  const resolution = resolveIndexedWorktreeOwner(worktreesByRepo, worktreeId)
  return resolution.kind === 'resolved' ? resolution.owner : null
}

/** Returns the caller's own row type: the index records where the owner is listed. */
export function findIndexedWorktreeOwnerForHost<T extends WorktreeOwnerRecord>(
  worktreesByRepo: Record<string, readonly T[]> | undefined,
  worktreeId: string,
  executionHostId: ExecutionHostId
): T | null {
  if (!worktreesByRepo) {
    return null
  }
  const index = getWorktreeCatalogIndex(worktreesByRepo)
  const locations = index.locations.get(worktreeId)
  if (!locations) {
    return null
  }
  if (!Array.isArray(locations)) {
    const row =
      index.rowsByOrdinal?.[locations.ordinal] ??
      worktreesByRepo[locations.bucket][locations.position]
    return worktreeOwnerMatchesHost(row, executionHostId) ? row : null
  }
  const entry = resolveDuplicateOwner(worktreesByRepo, index, locations, executionHostId)
  return entry.kind === 'resolved' ? entry.owner : null
}

export type IndexedWorktreeOwnerResolution<Row extends WorktreeOwnerRecord = WorktreeOwnerRecord> =
  | { kind: 'resolved'; owner: Row }
  | { kind: 'missing' }
  | { kind: 'ambiguous' }

const AMBIGUOUS_OWNER_ENTRY = { kind: 'ambiguous' } as const
const MISSING_OWNER_RESOLUTION = { kind: 'missing' } as const

function ownerAt<Row extends WorktreeOwnerRecord>(
  worktreesByRepo: VisibleCatalog<Row>,
  index: CatalogIndex<Row>,
  { bucket, position, ordinal }: WorktreeLocation
): ResolvedWorktreeOwnerEntry<Row> {
  const owners = (index.owners ??= [])
  return (owners[ordinal] ??= {
    kind: 'resolved',
    owner: index.rowsByOrdinal?.[ordinal] ?? worktreesByRepo[bucket][position],
    bucket,
    position
  })
}

function resolveDuplicateOwner<Row extends WorktreeOwnerRecord>(
  worktreesByRepo: VisibleCatalog<Row>,
  index: CatalogIndex<Row>,
  locations: readonly WorktreeLocation[],
  executionHostId?: ExecutionHostId
): IndexedWorktreeOwnerResolution<Row> {
  let matched: ResolvedWorktreeOwnerEntry<Row> | undefined
  for (const location of locations) {
    const entry = ownerAt(worktreesByRepo, index, location)
    if (executionHostId && !worktreeOwnerMatchesHost(entry.owner, executionHostId)) {
      continue
    }
    if (!matched) {
      matched = entry
    } else if (!sameWorktreeOwner(matched.owner, entry.owner)) {
      return AMBIGUOUS_OWNER_ENTRY
    }
  }
  return matched ?? MISSING_OWNER_RESOLUTION
}

export function resolveIndexedWorktreeOwner<Row extends WorktreeOwnerRecord>(
  worktreesByRepo: VisibleCatalog<Row> | undefined,
  worktreeId: string
): IndexedWorktreeOwnerResolution<Row> {
  if (!worktreesByRepo) {
    return MISSING_OWNER_RESOLUTION
  }
  const index = getWorktreeCatalogIndex(worktreesByRepo, true)
  const locations = index.locations.get(worktreeId)
  if (!locations) {
    return MISSING_OWNER_RESOLUTION
  }
  if (!Array.isArray(locations)) {
    return ownerAt(worktreesByRepo, index, locations)
  }
  return resolveDuplicateOwner(worktreesByRepo, index, locations)
}

/** All rows for `worktreeId` in catalog order, limited to one repo when supplied. */
export function findIndexedWorktreeRows<W extends WorktreeOwnerRecord>(
  worktreesByRepo: Record<string, readonly W[]> | undefined,
  repoId: string | null,
  worktreeId: string
): W[] {
  const locations = worktreesByRepo && worktreeLocations(worktreesByRepo, worktreeId)
  if (!worktreesByRepo || !locations) {
    return []
  }
  const rows: W[] = []
  for (const { bucket, position } of Array.isArray(locations) ? locations : [locations]) {
    if (repoId === null || bucket === repoId) {
      rows.push(worktreesByRepo[bucket][position])
    }
  }
  return rows
}

// Callers memoize on result-array identity, so matches must stay stable per (slice, id, host).
function getStableHostMatches(
  catalog: VisibleCatalog | DetectedCatalog,
  worktreeId: string,
  executionHostId: ExecutionHostId | undefined
): readonly WorktreeOwnerRecord[] {
  const index = getWorktreeCatalogIndex(catalog)
  const locations = index.locations.get(worktreeId)
  if (!locations) {
    return NO_DETECTED_WORKTREES
  }
  if (!Array.isArray(locations)) {
    const listing = catalog[locations.bucket]
    const row = ('worktrees' in listing ? listing.worktrees : listing)[locations.position]
    if (executionHostId && parseExecutionHostId(row.hostId)?.id !== executionHostId) {
      return NO_DETECTED_WORKTREES
    }
    const first = (index.firstSingleMatch ??= { ordinal: locations.ordinal, rows: [row] })
    if (first.ordinal === locations.ordinal) {
      return first.rows
    }
    const singleMatches = (index.singleMatches ??= [])
    return (singleMatches[locations.ordinal] ??= [row])
  }
  const key = catalogOwnerKey(worktreeId, executionHostId)
  const results = (index.matches ??= new Map())
  const cached = results.get(key)
  if (cached) {
    return cached
  }
  const matches: WorktreeOwnerRecord[] = []
  for (const { bucket, position } of locations) {
    const listing = catalog[bucket]
    const row = ('worktrees' in listing ? listing.worktrees : listing)[position]
    if (!executionHostId || parseExecutionHostId(row.hostId)?.id === executionHostId) {
      matches.push(row)
    }
  }
  const rows = matches.length > 0 ? matches : NO_DETECTED_WORKTREES
  results.set(key, rows)
  return rows
}

/**
 * Every detected publication of `worktreeId`, in catalog order. Rival repos may publish the same
 * id, so callers that fail closed on conflicts need all matches rather than one resolved owner.
 */
export function findIndexedDetectedWorktrees(
  detectedWorktreesByRepo: Record<string, DetectedWorktreeListing> | undefined,
  worktreeId: string,
  executionHostId?: ExecutionHostId
): readonly WorktreeOwnerRecord[] {
  if (!detectedWorktreesByRepo) {
    return NO_DETECTED_WORKTREES
  }
  return getStableHostMatches(detectedWorktreesByRepo, worktreeId, executionHostId)
}

export function hasIndexedDetectedWorktree(
  detectedWorktreesByRepo: Record<string, DetectedWorktreeListing> | undefined,
  worktreeId: string
): boolean {
  return detectedWorktreesByRepo
    ? worktreeLocations(detectedWorktreesByRepo, worktreeId) !== undefined
    : false
}

function catalogOwnerKey(id: string, executionHostId?: ExecutionHostId): string {
  return executionHostId ? `${id}\0${executionHostId}` : id
}

/** An unqualified lookup keeps a twin (same id on two hosts) distinct from a missing row. */
export function resolveIndexedFolderWorkspaceOwner(
  folderWorkspaces: readonly FolderWorkspaceOwnerRecord[] | undefined,
  folderWorkspaceId: string,
  executionHostId?: ExecutionHostId
): IndexedFolderWorkspaceOwnerResolution {
  if (!folderWorkspaces) {
    return { kind: 'missing' }
  }
  let index = folderWorkspaceOwnerIndexCache.get(folderWorkspaces)
  if (!index) {
    index = buildCatalogOwnerIndex(folderWorkspaces)
    folderWorkspaceOwnerIndexCache.set(folderWorkspaces, index)
  }
  return index.get(catalogOwnerKey(folderWorkspaceId, executionHostId)) ?? { kind: 'missing' }
}

/** An unqualified lookup keeps a twin (same id on two hosts) distinct from a missing row. */
export function resolveIndexedProjectGroupOwner(
  projectGroups: readonly ProjectGroupOwnerRecord[] | undefined,
  projectGroupId: string,
  executionHostId?: ExecutionHostId
): IndexedProjectGroupOwnerResolution {
  if (!projectGroups) {
    return { kind: 'missing' }
  }
  let index = projectGroupOwnerIndexCache.get(projectGroups)
  if (!index) {
    index = buildCatalogOwnerIndex(projectGroups)
    projectGroupOwnerIndexCache.set(projectGroups, index)
  }
  return index.get(catalogOwnerKey(projectGroupId, executionHostId)) ?? { kind: 'missing' }
}

export function findIndexedFolderWorkspaceOwner<T extends FolderWorkspaceOwnerRecord>(
  folderWorkspaces: readonly T[] | undefined,
  folderWorkspaceId: string,
  executionHostId?: ExecutionHostId
): T | null {
  const resolution = resolveIndexedFolderWorkspaceOwner(
    folderWorkspaces,
    folderWorkspaceId,
    executionHostId
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the index is built from and cached on this exact array, so its owner is one of the caller's T rows.
  return resolution.kind === 'resolved' ? (resolution.owner as T) : null
}

export function findIndexedProjectGroupOwner<T extends ProjectGroupOwnerRecord>(
  projectGroups: readonly T[] | undefined,
  projectGroupId: string,
  executionHostId?: ExecutionHostId
): T | null {
  const resolution = resolveIndexedProjectGroupOwner(projectGroups, projectGroupId, executionHostId)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the index is built from and cached on this exact array, so its owner is one of the caller's T rows.
  return resolution.kind === 'resolved' ? (resolution.owner as T) : null
}

/** All known publications in catalog order, including rival owners of the same id. */
export function findIndexedWorktrees(
  worktreesByRepo: VisibleCatalog | undefined,
  worktreeId: string,
  executionHostId?: ExecutionHostId
): readonly WorktreeOwnerRecord[] {
  return worktreesByRepo
    ? getStableHostMatches(worktreesByRepo, worktreeId, executionHostId)
    : NO_DETECTED_WORKTREES
}

/** Directory lookups retain first-publication precedence even when owner evidence is ambiguous. */
export function findFirstIndexedWorktree<T extends WorktreeOwnerRecord>(
  worktreesByRepo: Record<string, readonly T[]>,
  worktreeId: string
): T | undefined {
  const locations = worktreeLocations(worktreesByRepo, worktreeId)
  const at = Array.isArray(locations) ? locations[0] : locations
  return at ? worktreesByRepo[at.bucket]?.[at.position] : undefined
}

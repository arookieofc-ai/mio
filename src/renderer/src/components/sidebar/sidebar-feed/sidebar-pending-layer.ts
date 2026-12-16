import { groupedBy } from '../../../../../shared/collections/grouped-by'
import { createListenerSubscription } from '../../../../../shared/events/listener-set'
import { MIO_SIDEBAR_INPUTS_IS_MAIN } from '../../../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import {
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getFolderWorkspaceWorktreeHostId } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { SidebarFeedDomains } from '../../../../../shared/sidebar-list/feed/sidebar-feed-domains'
import {
  buildPairedServerRows,
  type PairedServerWorkspaceRow
} from '../../../../../shared/sidebar-list/feed-facts/paired-server-rows'
import {
  buildWorkspaceRows,
  type WorkspaceRow
} from '../../../../../shared/sidebar-list/feed-facts/workspace-rows'
import type { WorktreeLineage } from '../../../../../shared/worktree/lineage-types'
import type { WorktreeMeta } from '../../../../../shared/worktree/meta-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import {
  composeWorktreeHostIdentity,
  getExecutionHostIdFromWorktreeHostIdentity
} from '../../../../../shared/worktree/host-qualified-identity'
import {
  onDesktopSidebarFeedInstalled,
  refreshDesktopSidebarFeed,
  type DesktopSidebarFeed
} from './desktop-sidebar-feed'

// The row fields a sidebar drag, pin or rename writes, named alike in metadata and main's rows.
const ROW_WRITE_FIELDS = [
  'manualOrder',
  'workspaceStatus',
  'isPinned',
  'isArchived',
  'isUnread',
  'displayName'
] as const satisfies readonly (keyof WorktreeMeta &
  keyof WorkspaceRow &
  keyof PairedServerWorkspaceRow)[]

type RowWriteField = (typeof ROW_WRITE_FIELDS)[number]
type RowWriteValues = Partial<Pick<WorktreeMeta, RowWriteField>>

// Bounds what main never shows (a paired server that dropped a write); main's value wins after.
const PENDING_LIMIT_MS = 10_000

type PendingRow = {
  /** The operation it came from; answering and expiry find it by this, whatever it was trimmed to. */
  opId: number
  worktreeId: string
  /** Null: a local row whose metadata names no host, matched on every host. */
  hostId: ExecutionHostId | null
  /** The feed read sent once main answered; null while the operation runs. */
  answeredBy: number | null
}

type PendingRowWrite = PendingRow & { values: RowWriteValues }

type CreatedWorkspace = { worktree: Worktree } | { folderWorkspace: FolderWorkspace }

/** The window's own sidebar operations main's feed does not show yet. */
export type SidebarPendingLayer = {
  writes: readonly PendingRowWrite[]
  created: readonly (PendingRow & { workspace: CreatedWorkspace })[]
}

export type SidebarRowWrite = {
  worktreeId: string
  updates: Partial<WorktreeMeta>
  executionHostId?: ExecutionHostId
}

let layer: SidebarPendingLayer = { writes: [], created: [] }
let lastOpId = 0
const listeners = new Set<() => void>()
let detachSettlement: (() => void) | null = null

function publish(next: SidebarPendingLayer): void {
  layer = next
  listeners.forEach((listener) => listener())
}

function targetsHost(entry: PendingRow, hostId: ExecutionHostId | null): boolean {
  return entry.hostId === null || entry.hostId === hostId
}

function serverRowHostId(row: PairedServerWorkspaceRow): ExecutionHostId | null {
  return getExecutionHostIdFromWorktreeHostIdentity(row.key) ?? null
}

function answered(entry: PendingRow, installed: DesktopSidebarFeed): boolean {
  return entry.answeredBy !== null && installed.readId >= entry.answeredBy
}

function matchingRows<Row>(
  rows: ReadonlyMap<string, Row>,
  count: number,
  idOf: (row: Row) => string
) {
  let index: Map<string, Row[]> | undefined
  return (id: string) => {
    if (count === 1) {
      return [...rows.values()].filter((row) => idOf(row) === id)
    }
    index ??= groupedBy([...rows.values()], idOf)
    return index.get(id) ?? []
  }
}

function settle(installed: DesktopSidebarFeed): void {
  const count = layer.writes.length + layer.created.length
  if (!count) {
    return
  }
  const { workspaces, pairedServerRows } = installed.domains
  const servers = matchingRows(pairedServerRows, count, (row) => row.worktreeId)
  const local = matchingRows(workspaces, layer.created.length, (row) => row.id)
  /** Local writes answer after main applies them, so post-answer reads show them. Server rows arrive later through change events; retain optimistic writes until their values echo. */
  const writes = layer.writes.filter(
    (write) =>
      !answered(write, installed) ||
      (pairedServerRows.size > 0 &&
        servers(write.worktreeId).some(
          (row) =>
            targetsHost(write, serverRowHostId(row)) &&
            ROW_WRITE_FIELDS.some(
              (field) => field in write.values && row[field] !== write.values[field]
            )
        ))
  )
  /** Main announces a new workspace after it answers the create, so it holds until main lists it. */
  const created = layer.created.filter(
    (entry) =>
      !answered(entry, installed) ||
      (!local(entry.worktreeId).some((row) =>
        targetsHost(entry, normalizeExecutionHostId(row.hostId))
      ) &&
        !servers(entry.worktreeId).some((row) => targetsHost(entry, serverRowHostId(row))))
  )
  if (writes.length !== layer.writes.length || created.length !== layer.created.length) {
    publish({ writes, created })
  }
}

/** Marks operations answered and reads main again; drops whichever main still has not shown later. */
function answer(opIds: ReadonlySet<number>, key: keyof SidebarPendingLayer): void {
  const answeredBy = refreshDesktopSidebarFeed()
  const ours = (entry: PendingRow): boolean => opIds.has(entry.opId)
  publish({
    ...layer,
    [key]: layer[key].map((entry) => (ours(entry) ? { ...entry, answeredBy } : entry))
  })
  setTimeout(() => {
    if (layer[key].some(ours)) {
      console.warn('[sidebar] main never showed a pending sidebar change; showing main’s value')
      publish({ ...layer, [key]: layer[key].filter((entry) => !ours(entry)) })
    }
  }, PENDING_LIMIT_MS)
}

function startSettling(): void {
  detachSettlement ??= onDesktopSidebarFeedInstalled(settle)
}

function pickRowFields(
  from: RowWriteValues,
  keep: (field: RowWriteField) => boolean
): RowWriteValues | null {
  const values: RowWriteValues = {}
  const fields = ROW_WRITE_FIELDS.filter((field) => field in from && keep(field))
  fields.forEach(<Field extends RowWriteField>(field: Field) => {
    values[field] = from[field]
  })
  return fields.length > 0 ? values : null
}

function writeKey(write: PendingRow): string {
  return composeWorktreeHostIdentity(write.hostId ?? undefined, write.worktreeId)
}

/** Earlier writes give up the fields a newer write to the same row sets, so the newest shows. */
function supersede(
  writes: readonly PendingRowWrite[],
  newer: readonly PendingRowWrite[]
): PendingRowWrite[] {
  if (writes.length === 0) {
    return []
  }
  const fieldsByRow = new Map<string, RowWriteValues>()
  for (const write of newer) {
    const key = writeKey(write)
    fieldsByRow.set(key, { ...fieldsByRow.get(key), ...write.values })
  }
  return writes.flatMap((write) => {
    const covered = fieldsByRow.get(writeKey(write))
    if (!covered) {
      return [write]
    }
    const values = pickRowFields(write.values, (field) => !(field in covered))
    return values ? [{ ...write, values }] : []
  })
}

/** Overlay this window’s pending row writes until main catches up; main then wins, including refusal outcomes. */
export function withPendingSidebarRowWrites<T>(
  readWrites: () => readonly SidebarRowWrite[],
  operation: () => Promise<T>
): Promise<T> {
  if (!MIO_SIDEBAR_INPUTS_IS_MAIN) {
    return operation()
  }
  const added = readWrites().flatMap((write): PendingRowWrite[] => {
    const values = pickRowFields(write.updates, () => true)
    const hostId = normalizeExecutionHostId(write.executionHostId)
    return values
      ? [{ opId: ++lastOpId, worktreeId: write.worktreeId, hostId, values, answeredBy: null }]
      : []
  })
  if (added.length === 0) {
    return operation()
  }
  startSettling()
  publish({ ...layer, writes: [...supersede(layer.writes, added), ...added] })
  // A write that never answers stays shown, as the store keeps its own optimistic value.
  const running = operation()
  const opIds = new Set(added.map((write) => write.opId))
  const settleAdded = (): void => answer(opIds, 'writes')
  void running.then(settleAdded, settleAdded)
  return running
}

/** Switch point. Lists a workspace the window just created until main's feed lists it too. */
export function holdCreatedSidebarWorkspace(workspace: CreatedWorkspace): void {
  if (!MIO_SIDEBAR_INPUTS_IS_MAIN) {
    return
  }
  const [worktreeId, rawHostId] =
    'worktree' in workspace
      ? [workspace.worktree.id, workspace.worktree.hostId]
      : [
          folderWorkspaceKey(workspace.folderWorkspace.id),
          getFolderWorkspaceWorktreeHostId(workspace.folderWorkspace)
        ]
  const entry = {
    opId: ++lastOpId,
    worktreeId,
    hostId: normalizeExecutionHostId(rawHostId),
    workspace,
    answeredBy: null
  }
  startSettling()
  publish({ ...layer, created: [...layer.created, entry] })
  answer(new Set([entry.opId]), 'created')
}

function patch<Row extends Partial<Pick<WorkspaceRow, RowWriteField>>>(
  row: Row,
  hostId: ExecutionHostId | null,
  writes: readonly PendingRowWrite[]
): Row {
  let patched = row
  for (const write of writes) {
    if (targetsHost(write, hostId)) {
      patched = { ...patched, ...write.values }
    }
  }
  return patched
}

function withMissing<Key, Row>(
  rows: ReadonlyMap<Key, Row>,
  added: ReadonlyMap<Key, Row>
): Map<Key, Row> {
  const merged = new Map(rows)
  for (const [key, row] of added) {
    if (!merged.has(key)) {
      merged.set(key, row)
    }
  }
  return merged
}

/** Main's inputs with the window's pending operations over them; the same object when none. */
export function overlaySidebarPendingLayer(
  domains: SidebarFeedDomains,
  pending: SidebarPendingLayer,
  catalog: { repos: readonly Repo[]; lineageById: Readonly<Record<string, WorktreeLineage>> }
): SidebarFeedDomains {
  const { writes, created } = pending
  if (writes.length === 0 && created.length === 0) {
    return domains
  }
  const createdCatalog = {
    ...catalog,
    worktrees: created.flatMap(({ workspace }) =>
      'worktree' in workspace ? [workspace.worktree] : []
    ),
    folderWorkspaces: created.flatMap(({ workspace }) =>
      'folderWorkspace' in workspace ? [workspace.folderWorkspace] : []
    )
  }
  const workspaces = created.length
    ? withMissing(domains.workspaces, buildWorkspaceRows(createdCatalog))
    : new Map(domains.workspaces)
  // Main lists a paired server's new row only once the server's own list reaches it.
  const pairedServerRows = created.length
    ? withMissing(domains.pairedServerRows, buildPairedServerRows(createdCatalog))
    : new Map(domains.pairedServerRows)
  const writesById = groupedBy(writes, (write) => write.worktreeId)
  for (const [identity, row] of workspaces) {
    const updates = writesById.get(row.id)
    if (updates) {
      workspaces.set(identity, patch(row, normalizeExecutionHostId(row.hostId), updates))
    }
  }
  for (const [key, row] of pairedServerRows) {
    const updates = writesById.get(row.worktreeId)
    if (updates) {
      pairedServerRows.set(key, patch(row, serverRowHostId(row), updates))
    }
  }
  return { ...domains, workspaces, pairedServerRows }
}

export const subscribeSidebarPendingLayer = createListenerSubscription(listeners)

export function readSidebarPendingLayer(): SidebarPendingLayer {
  return layer
}

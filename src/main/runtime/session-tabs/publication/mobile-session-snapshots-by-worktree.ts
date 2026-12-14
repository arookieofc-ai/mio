import { ReverseIndexedMap } from '../../../../shared/collections/reverse-indexed-map'
import { worktreeIdentityKey } from '../../../../shared/worktree/id'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

function collectSnapshotPtyIds(snapshot: RuntimeMobileSessionTabsSnapshot): Set<string> {
  const ptyIds = new Set<string>()
  for (const tab of snapshot.tabs) {
    if (tab.type !== 'terminal') {
      continue
    }
    if (typeof tab.ptyId === 'string') {
      ptyIds.add(tab.ptyId)
    }
    const layoutPtyId = tab.parentLayout?.ptyIdsByLeafId?.[tab.leafId]
    if (typeof layoutPtyId === 'string') {
      ptyIds.add(layoutPtyId)
    }
  }
  return ptyIds
}

/** Indexes PTYs inside the map's own writes so PTY title/output fanout never scans the fleet. */
export class MobileSessionSnapshotsByWorktree extends ReverseIndexedMap<
  string,
  RuntimeMobileSessionTabsSnapshot,
  string
> {
  constructor() {
    // Version-only bumps reuse the tabs array, so the indexed PTYs cannot have changed.
    super(collectSnapshotPtyIds, (previous, next) => previous.tabs === next.tabs)
  }

  // Status-only changes owe one version bump, paid when a client frame is next built.
  private readonly owedVersions = new Set<string>()
  // A fresh mark per owe stands in for the stored object, so queued frames see the newer status as a change.
  private readonly deliveryMarks = new Map<string, unknown>()
  private deliveryMarkSequence = 0
  private payingWorktreeId: string | null = null
  private readonly keysByIdentity = new Map<string, Set<string>>()

  private static readonly emptyIdentitySet: ReadonlySet<string> = new Set()

  worktreeIdsForPty(ptyId: string): ReadonlySet<string> {
    return this.keysFor(ptyId)
  }

  worktreeIdsForIdentity(worktreeId: string): ReadonlySet<string> {
    return (
      this.keysByIdentity.get(worktreeIdentityKey(worktreeId)) ??
      MobileSessionSnapshotsByWorktree.emptyIdentitySet
    )
  }

  oweVersion(worktreeId: string): void {
    this.owedVersions.add(worktreeId)
    this.deliveryMarks.set(worktreeId, ++this.deliveryMarkSequence)
  }

  /** A change no listener reads: owe the bump but pin the current source, or a queued frame would drop unreplaced. */
  oweUnpublishedVersion(worktreeId: string): void {
    this.owedVersions.add(worktreeId)
    if (!this.deliveryMarks.has(worktreeId)) {
      // Paying keeps marks, so this survives until a real change replaces the snapshot.
      this.deliveryMarks.set(worktreeId, this.get(worktreeId))
    }
  }

  /** Runs pay only when a bump is owed; paying only catches the version up, so it keeps the delivery mark. */
  payOwedVersion<T>(worktreeId: string, pay: () => T): T | undefined {
    if (!this.owedVersions.delete(worktreeId)) {
      return undefined
    }
    this.payingWorktreeId = worktreeId
    try {
      return pay()
    } finally {
      this.payingWorktreeId = null
    }
  }

  /** Changes exactly when the stored snapshot or its owed status changes, so queued frames can tell they are stale. */
  deliverySource(worktreeId: string): unknown {
    return this.deliveryMarks.get(worktreeId) ?? this.get(worktreeId)
  }

  override set(key: string, value: RuntimeMobileSessionTabsSnapshot): this {
    const previous = super.get(key)
    if (this.payingWorktreeId !== key) {
      this.deliveryMarks.delete(key)
      if (!previous || value.snapshotVersion > previous.snapshotVersion) {
        this.owedVersions.delete(key)
      }
    }
    if (previous === undefined) {
      const identity = worktreeIdentityKey(key)
      let ids = this.keysByIdentity.get(identity)
      if (!ids) {
        ids = new Set()
        this.keysByIdentity.set(identity, ids)
      }
      ids.add(key)
    }
    return super.set(key, value)
  }

  override delete(key: string): boolean {
    this.owedVersions.delete(key)
    this.deliveryMarks.delete(key)
    const deleted = super.delete(key)
    if (deleted) {
      const identity = worktreeIdentityKey(key)
      const ids = this.keysByIdentity.get(identity)
      if (ids) {
        ids.delete(key)
        if (ids.size === 0) {
          this.keysByIdentity.delete(identity)
        }
      }
    }
    return deleted
  }

  override clear(): void {
    this.owedVersions.clear()
    this.deliveryMarks.clear()
    this.keysByIdentity.clear()
    super.clear()
  }
}

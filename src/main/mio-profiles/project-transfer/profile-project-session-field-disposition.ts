import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'

export type SessionFieldRepoRemovalDisposition =
  /** Delete map keys belonging to the repo. */
  | 'prunedByOwnerKey'
  /** Prune by derived IDs, pane keys or scalar rules. */
  | 'prunedByBespokeRule'
  /** Untouched here; entries below distinguish other pruning paths from known residue. */
  | 'notRepoScoped'

export type SessionFieldTransferDisposition =
  /** Rekey to the destination repo and clone values. */
  | 'copiedByOwnerKey'
  /** Copy with element-level rekeying or filtering. */
  | 'copiedByBespokeRule'
  /** Source-profile-only entities cannot transfer. */
  | 'notTransferred'

export type SessionFieldWorkspaceRemovalDisposition =
  /** Delete the removed workspace's key. */
  | 'ownerKey'
  /** Delete entries keyed by the removed workspace's terminal tab IDs. */
  | 'ownerTabKey'
  /** Delete `tabId:leafId` entries of the removed workspace's terminal tabs. */
  | 'ownerPaneKey'
  /** Delete entries whose record names the removed workspace. */
  | 'ownerRow'
  /** Removed by a rule in removeWorkspaceSessionOwners. */
  | 'bespoke'
  /** Not workspace-scoped. */
  | 'kept'

type SessionFieldDisposition = {
  onRepoRemoval: SessionFieldRepoRemovalDisposition
  onTransfer: SessionFieldTransferDisposition
  onWorkspaceRemoval: SessionFieldWorkspaceRemovalDisposition
}

function profileLocal<W extends SessionFieldWorkspaceRemovalDisposition>(onWorkspaceRemoval: W) {
  return {
    onRepoRemoval: 'notRepoScoped',
    onTransfer: 'notTransferred',
    onWorkspaceRemoval
  } as const
}

function bespokeTransfer<W extends SessionFieldWorkspaceRemovalDisposition>(onWorkspaceRemoval: W) {
  return {
    onRepoRemoval: 'prunedByBespokeRule',
    onTransfer: 'copiedByBespokeRule',
    onWorkspaceRemoval
  } as const
}

function ownerKeyed<
  T extends SessionFieldTransferDisposition,
  W extends SessionFieldWorkspaceRemovalDisposition
>(onTransfer: T, onWorkspaceRemoval: W) {
  return { onRepoRemoval: 'prunedByOwnerKey', onTransfer, onWorkspaceRemoval } as const
}

/** Classify every persisted field so owner-keyed pruning/transfer cannot omit additions.
 * Transferable additions still require manual updates to mergeWorkspaceSessions. */
export const WORKSPACE_SESSION_FIELD_DISPOSITION = {
  // Residue: renderer reads validate this ID against live repos, so dead IDs resolve to none.
  activeRepoId: profileLocal('kept'),
  activeWorkspaceKey: bespokeTransfer('bespoke'),
  activeWorkspaceExecutionHostId: profileLocal('kept'),
  activeWorktreeId: bespokeTransfer('bespoke'),
  // Owner removal clears this when its tab dies; repo removal can leave it stale.
  activeTabId: profileLocal('bespoke'),
  tabsByWorktree: bespokeTransfer('bespoke'),
  // Follow tab IDs removed or carried by terminal maps.
  terminalLayoutsByTabId: bespokeTransfer('ownerTabKey'),
  localOnlyScrollbackByTabId: bespokeTransfer('ownerTabKey'),
  activeWorktreeIdsOnShutdown: bespokeTransfer('bespoke'),
  openFilesByWorktree: ownerKeyed('copiedByBespokeRule', 'ownerKey'),
  activeFileIdByWorktree: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  markdownFrontmatterVisible: bespokeTransfer('bespoke'),
  browserTabsByWorktree: bespokeTransfer('bespoke'),
  // Follow browser workspace IDs resolved above.
  browserPagesByWorkspace: bespokeTransfer('bespoke'),
  activeBrowserTabIdByWorktree: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  // Paired devices/browser profiles are source-scoped; copying rows would strand unavailable tabs.
  clientHostedBrowserPagesByWorktree: ownerKeyed('notTransferred', 'ownerKey'),
  // Environment cleanup debt outlives individual repos.
  clientHostedBrowserCloseIntentsByEnvironment: profileLocal('kept'),
  pairedTerminalTabCloseIntentsByEnvironment: profileLocal('kept'),
  activeTabTypeByWorktree: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  browserUrlHistory: profileLocal('kept'),
  workspaceDocHistory: profileLocal('kept'),
  activeTabIdByWorktree: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  unifiedTabs: ownerKeyed('copiedByBespokeRule', 'ownerKey'),
  tabGroups: ownerKeyed('copiedByBespokeRule', 'ownerKey'),
  tabGroupLayouts: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  activeGroupIdByWorktree: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  activeConnectionIdsAtShutdown: profileLocal('kept'),
  // Residue: neither path prunes removed tabs’ remote session IDs.
  remoteSessionIdsByTabId: profileLocal('ownerTabKey'),
  desktopRelayOwnerByTabId: profileLocal('ownerTabKey'),
  desktopRelayAdoptionVersion: profileLocal('kept'),
  lastVisitedAtByWorktreeId: ownerKeyed('copiedByOwnerKey', 'bespoke'),
  defaultTerminalTabsAppliedByWorktreeId: ownerKeyed('copiedByOwnerKey', 'ownerKey'),
  // Owner scans prune by worktreeId, but cross-profile source removal has no scan and leaves residue.
  sleepingAgentSessionsByPaneKey: profileLocal('ownerRow'),
  terminalPtyIncarnationsByPaneKey: bespokeTransfer('ownerPaneKey'),
  // Owner-key helpers also accept bare repo IDs.
  terminalTopologyRevisionByRepoId: ownerKeyed('copiedByOwnerKey', 'bespoke'),
  terminalSurfaceTombstonesByPaneKey: bespokeTransfer('ownerRow'),
  // Pruned by worktreeId during owner removal; transferred source residue clears on next profile load.
  closedTerminalTabTombstonesByTabId: profileLocal('ownerRow'),
  // Owner removal prunes by worktreeId; closed panes do not transfer.
  closedTerminalPanesByPaneKey: profileLocal('ownerRow')
} as const satisfies Record<keyof WorkspaceSessionState, SessionFieldDisposition>

// Missing classifications would leak state belonging to removed projects.
type UnclassifiedSessionField = Exclude<
  keyof WorkspaceSessionState,
  keyof typeof WORKSPACE_SESSION_FIELD_DISPOSITION
>
const exhaustive: [UnclassifiedSessionField] extends [never] ? true : never = true
void exhaustive

const SESSION_FIELDS = Object.keys(
  WORKSPACE_SESSION_FIELD_DISPOSITION
) as (keyof WorkspaceSessionState)[]

export const SESSION_FIELDS_PRUNED_BY_OWNER_KEY = SESSION_FIELDS.filter(
  (field) => WORKSPACE_SESSION_FIELD_DISPOSITION[field].onRepoRemoval === 'prunedByOwnerKey'
)

export const SESSION_FIELDS_COPIED_BY_OWNER_KEY = SESSION_FIELDS.filter(
  (field) => WORKSPACE_SESSION_FIELD_DISPOSITION[field].onTransfer === 'copiedByOwnerKey'
)

export function sessionFieldsRemovedWithWorkspace(
  disposition: SessionFieldWorkspaceRemovalDisposition
): (keyof WorkspaceSessionState)[] {
  return SESSION_FIELDS.filter(
    (field) => WORKSPACE_SESSION_FIELD_DISPOSITION[field].onWorkspaceRemoval === disposition
  )
}

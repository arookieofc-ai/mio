import { shouldMountBackgroundWorktreeTab } from './background-terminal-worktree-mount'

/** Tabs a restricted mount did not admit have no pane, so parked watchers observe them. */
export function withUnadmittedMountTabIds(
  parkedEquivalentTabIds: ReadonlySet<string> | null,
  restrictedTabIds: ReadonlySet<string> | null,
  tabs: readonly { id: string }[]
): ReadonlySet<string> | null {
  let merged: Set<string> | null = null
  for (const { id } of tabs) {
    if (
      !shouldMountBackgroundWorktreeTab(restrictedTabIds, id) &&
      !parkedEquivalentTabIds?.has(id)
    ) {
      merged ??= new Set(parkedEquivalentTabIds)
      merged.add(id)
    }
  }
  return merged ?? parkedEquivalentTabIds
}

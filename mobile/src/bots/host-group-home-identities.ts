import { isHome } from '../../../src/shared/bots/bot-homes'
import { parseWorkspaceKey } from '../../../src/shared/workspace/identity/workspace-scope'
import { composeWorktreeHostIdentity } from '../../../src/shared/worktree/host-qualified-identity'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'
import type { ListedHostBots } from './host-bot-listing'

/** The host rows that are its groups' homes, which list as rooms, never as folders. */
export function hostGroupHomeIdentities(
  listing: ListedHostBots,
  hostRows: readonly Worktree[]
): string[] {
  if (!listing.groups?.length) {
    return []
  }
  const homes = listing.groups.map((group) => ({
    folderWorkspaceId: group.folderWorkspaceId,
    hostId: listing.hostId
  }))
  return hostRows.flatMap((row) => {
    const scope = parseWorkspaceKey(row.worktreeId)
    return scope?.type === 'folder' &&
      isHome({ id: scope.folderWorkspaceId, executionHostId: listing.hostId }, homes)
      ? [composeWorktreeHostIdentity(listing.hostId, row.worktreeId)]
      : []
  })
}

import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useMemo } from 'react'
import { useBots } from '@/lib/bot-catalog'
import { readBots } from '@/lib/bot-catalog-snapshot'
import { selectBotsListed } from '@/components/sidebar/sidebar-section-visibility'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { RuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { selectSidebarChildrenByParentIdentity } from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
import { getBotHomes, getBotListedWorktreeIdentities } from '../../../../shared/bots/bot-homes'
import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../shared/worktree/types'

const NONE: ReadonlySet<string> = new Set()
const NO_CHILDREN: ReadonlyMap<string, readonly Worktree[]> = new Map()

function listedIdentities(
  bots: readonly Bot[],
  folderWorkspaces: readonly FolderWorkspace[],
  childrenByParent: ReadonlyMap<string, readonly Worktree[]>
): ReadonlySet<string> {
  return bots.length === 0
    ? NONE
    : getBotListedWorktreeIdentities(
        getBotHomes(bots, folderWorkspaces).map(({ home }) => home),
        childrenByParent
      )
}

/** The worktrees to leave out of their project list while Hide bot workspaces is on and the Bots section shows them. */
export function readBotListedWorktreeIdentities(
  state: AppState,
  statuses: RuntimeStatuses
): ReadonlySet<string> {
  const bots = state.hideBotCreatedWorkspaces && selectBotsListed(state) ? readBots() : []
  if (bots.length === 0) {
    return NONE
  }
  return listedIdentities(
    bots,
    selectFolderWorkspaces(state),
    selectSidebarChildrenByParentIdentity(state, statuses)
  )
}

/** The worktrees to leave out of their project list while Hide bot workspaces is on and the Bots section shows them. */
export function useBotListedWorktreeIdentities(): ReadonlySet<string> {
  const hideBotCreated = useAppStore((s) => s.hideBotCreatedWorkspaces)
  const botsEnabled = useAppStore(selectBotsListed)
  const bots = useBots(hideBotCreated && botsEnabled)
  const folderWorkspaces = useAppStore((s) => selectFolderWorkspaces(s))
  // With no bot to list, Projects skip the sidebar-wide children projection.
  const childrenByParent = useAppStoreWithHostStatuses((s, statuses) =>
    bots.length === 0 ? NO_CHILDREN : selectSidebarChildrenByParentIdentity(s, statuses)
  )
  return useMemo(
    () => listedIdentities(bots, folderWorkspaces, childrenByParent),
    [bots, folderWorkspaces, childrenByParent]
  )
}

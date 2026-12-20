import { worktreesUnderHomes } from '../../bots/bot-handed-workspaces'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'

type BotWorkspaceOwnerDependencies = {
  listBots(): readonly { id: string; folderWorkspaceId: string }[]
  getWorkspaceLineage(): Parameters<typeof worktreesUnderHomes>[0]
}

/** Finds the bot that owns a home or a worktree handed down from that home. */
export function botOfWorkspace(
  deps: BotWorkspaceOwnerDependencies,
  worktreeId: string
): string | null {
  const homes = new Map<string, string>(
    deps.listBots().map((bot) => [folderWorkspaceKey(bot.folderWorkspaceId), bot.id])
  )
  const home = homes.get(worktreeId)
  if (home) {
    return home
  }
  const handed = worktreesUnderHomes(deps.getWorkspaceLineage(), [...homes.keys()])
  for (const [homeKey, ids] of handed) {
    if (ids.has(worktreeId)) {
      return homes.get(homeKey) ?? null
    }
  }
  return null
}

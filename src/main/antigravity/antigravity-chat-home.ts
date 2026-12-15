import { join } from 'node:path'
import { ANTIGRAVITY_ACP_HOME } from '../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'

/** GEMINI_HOME of Mio's managed Antigravity chat, under the host's state directory. */
export const ANTIGRAVITY_CHAT_HOME_FOLDER = 'antigravity-chat'

/** GEMINI_HOME of current managed Antigravity chat; non-Google chats run here. */
export const ANTIGRAVITY_AGY_CHAT_HOME_FOLDER = 'antigravity-agy-chat'

/** The managed server's transcripts, outside the CLI's ~/.gemini tree that history scans by default. */
export function antigravityChatBrainDir(stateDirectory: string): string {
  return join(stateDirectory, ANTIGRAVITY_CHAT_HOME_FOLDER, ANTIGRAVITY_ACP_HOME, 'brain')
}

export const ANTIGRAVITY_MANAGED_CHAT_HOMES = [
  ANTIGRAVITY_AGY_CHAT_HOME_FOLDER,
  ANTIGRAVITY_CHAT_HOME_FOLDER
]

/** Current home first, followed by the retired server's. */
export function antigravityManagedChatBrainDirs(stateDirectory: string): string[] {
  return ANTIGRAVITY_MANAGED_CHAT_HOMES.map((folder) =>
    join(stateDirectory, folder, ANTIGRAVITY_ACP_HOME, 'brain')
  )
}

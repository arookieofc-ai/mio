import { homedir } from 'node:os'
import { join } from 'node:path'

export const MANAGED_HOOK_SCRIPTS_DIR_NAME = 'agent-hooks'

// Parallel Mio instances must share one user-wide script path.
export function getSharedManagedScriptPath(scriptFileName: string): string {
  return join(homedir(), '.mio', MANAGED_HOOK_SCRIPTS_DIR_NAME, scriptFileName)
}

import { restoreOrStripOverlayEnv } from '../../../shared/agent-launch/startup/agent-overlay-env'
import { MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS } from '../../../shared/agent-launch/environment/managed-data-account-environment'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { deleteEnvKeys } from '../../provider-process/provider-process-launch'
import { isOpenCodeLegacySharedConfigDir } from '../status-hooks/legacy-shared-config-dir'

const MIO_ENV_PREFIXES = ['MIO_OPENCODE_', 'MIO_DATA_ACCOUNT_']
const CONFIG_DIR_KEYS = {
  primary: 'OPENCODE_CONFIG_DIR',
  overlay: 'MIO_OPENCODE_CONFIG_DIR',
  source: 'MIO_OPENCODE_SOURCE_CONFIG_DIR'
}

/** Run after account setup: restore user config and remove terminal-hook/account inheritance.
 * Return keys the child must not inherit; structured chats report status through chat. */
export function scrubOpenCodeAcpEnvironment(
  env: Record<string, string>,
  inherited: NodeJS.ProcessEnv,
  userDataPath: string | null = mioUserDataPath()
): string[] {
  const view: Record<string, string> = {}
  for (const key of Object.values(CONFIG_DIR_KEYS)) {
    const value = readEnvironmentVariable(env, key) ?? readEnvironmentVariable(inherited, key)
    if (value !== undefined) {
      view[key] = value
    }
  }
  restoreOrStripOverlayEnv(view, { ...CONFIG_DIR_KEYS, preserveExplicitPrimary: true }, {})
  const removed: string[] = []
  deleteEnvKeys(env, ['OPENCODE_CONFIG_DIR'])
  if (
    view.OPENCODE_CONFIG_DIR === undefined ||
    (userDataPath !== null &&
      isOpenCodeLegacySharedConfigDir(view.OPENCODE_CONFIG_DIR, userDataPath))
  ) {
    removed.push('OPENCODE_CONFIG_DIR')
  } else {
    env.OPENCODE_CONFIG_DIR = view.OPENCODE_CONFIG_DIR
  }
  // Account keys left unset by the child environment must not leak from the terminal overlay.
  for (const key of MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS) {
    if (readEnvironmentVariable(env, key) === undefined) {
      removed.push(key)
    }
  }
  for (const key of new Set([...Object.keys(env), ...Object.keys(inherited)])) {
    const name = process.platform === 'win32' ? key.toUpperCase() : key
    if (MIO_ENV_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      delete env[key]
      removed.push(key)
    }
  }
  return removed
}

function mioUserDataPath(): string | null {
  try {
    return getAppEnvironment().getPath('userData')
  } catch {
    return null
  }
}

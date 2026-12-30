import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import { addWslEnvKeys } from '../../shared/shell/wsl/wsl-env'
import { deleteEnvKeys } from '../provider-process/provider-process-launch'
import { windowsDevinLaunchEnvironment } from './devin-profile'
import { wslAccountLaunchEnvironment } from './wsl-launch-environment'
import { bindNativeCliHome } from '../../shared/agent-launch/environment/native-cli-account-environment'
import {
  isNativeCliAccountProvider,
  nativeCliHome,
  type ManagedDataAccountProvider
} from '../../shared/agent-accounts/managed-account-types'
import {
  getManagedDataAccountService,
  ManagedAccountNotFoundError,
  type ManagedDataAccountService
} from './service'
import { MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS } from '../../shared/agent-launch/environment/managed-data-account-environment'
import { getAgentLaunchExecutableName } from '../../shared/agent-launch/startup/agent-command-line-intent'
import {
  MANAGED_DATA_ACCOUNT_RESUME_ENV,
  SYSTEM_DATA_ACCOUNT_RESUME_ID
} from '../../shared/agent-launch/environment/managed-data-account-resume'

export async function applyManagedDataAccountEnvironment(
  environment: Record<string, string>,
  options: {
    launchAgent?: TuiAgent
    launchCommand?: string
    isWsl?: boolean
    wslDistro?: string | null
  }
): Promise<void> {
  const requestedAccountId = environment[MANAGED_DATA_ACCOUNT_RESUME_ENV]
  delete environment[MANAGED_DATA_ACCOUNT_RESUME_ENV]
  const service = getManagedDataAccountService()
  service.restoreOriginalEnvironment(environment)
  const inherited = { ...process.env }
  service.restoreOriginalEnvironment(inherited)
  for (const key of MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS) {
    const value = inherited[key]
    if (environment[key] === undefined && value !== undefined) {
      environment[key] = value
    }
  }
  const agent = options.launchAgent ?? getAgentLaunchExecutableName(options.launchCommand)
  const provider =
    agent === 'opencode' || agent === 'opencode2'
      ? 'opencode'
      : agent && (agent === 'devin' || agent === 'gemini' || isNativeCliAccountProvider(agent))
        ? agent
        : null
  if (!provider) {
    return
  }
  const selected = options.isWsl
    ? await wslAccountLaunchEnvironment(provider, requestedAccountId, options.wslDistro)
    : await managedAccountLaunchEnvironment(service, provider, requestedAccountId)
  if (provider === 'gemini' || isNativeCliAccountProvider(provider)) {
    const variable = nativeCliHome[provider]
    const home = selected[variable]
    if (home) {
      bindNativeCliHome(environment, provider, home, true)
      if (options.isWsl) {
        addWslEnvKeys(environment, [
          `${variable}/u`,
          'MIO_DATA_ACCOUNT_PROVIDER/u',
          'MIO_DATA_ACCOUNT_DATA_HOME/u'
        ])
      }
    }
    return
  }
  if (!selected.XDG_DATA_HOME) {
    if (
      !options.isWsl &&
      provider === 'opencode' &&
      requestedAccountId === SYSTEM_DATA_ACCOUNT_RESUME_ID
    ) {
      // Later launch checks can't see the consumed request; a bare marker means the System store.
      environment.MIO_DATA_ACCOUNT_PROVIDER = provider
    }
    return
  }
  service.captureOriginalEnvironment(environment, selected)
  if (provider === 'devin' && process.platform === 'win32' && !options.isWsl) {
    const launch = await windowsDevinLaunchEnvironment(selected.XDG_DATA_HOME)
    deleteEnvKeys(environment, Object.keys(launch))
    Object.assign(environment, launch)
    environment.MIO_DATA_ACCOUNT_DEVIN_SESSIONS = launch.DEVIN_SESSIONS_DIR
  }
  deleteEnvKeys(environment, Object.keys(selected))
  Object.assign(environment, selected)
  environment.MIO_DATA_ACCOUNT_DATA_HOME = selected.XDG_DATA_HOME
  environment.MIO_DATA_ACCOUNT_STATE_HOME = selected.XDG_STATE_HOME
  environment.MIO_DATA_ACCOUNT_PROVIDER = provider
  if (options.isWsl) {
    addWslEnvKeys(environment, [
      'MIO_DATA_ACCOUNT_DATA_HOME/u',
      'MIO_DATA_ACCOUNT_STATE_HOME/u',
      'MIO_DATA_ACCOUNT_PROVIDER/u',
      'XDG_DATA_HOME/u',
      'XDG_STATE_HOME/u',
      ...(provider === 'opencode' ? ['OPENCODE_DB/u', 'OPENCODE_AUTH_CONTENT/u'] : []),
      ...(selected.OPENCODE_CONFIG ? ['OPENCODE_CONFIG/u', 'MIO_DATA_ACCOUNT_CONFIG/u'] : [])
    ])
  }
  if (provider === 'opencode') {
    // Clear overrides that could bypass the selected profile's credentials.
    environment.OPENCODE_AUTH_CONTENT = ''
    environment.OPENCODE_DB = 'opencode.db'
    if (selected.OPENCODE_CONFIG) {
      environment.MIO_DATA_ACCOUNT_CONFIG = selected.OPENCODE_CONFIG
    }
  }
}

/** A resumed session's owning store wins; a removed owner falls back to the active account. */
export async function managedAccountLaunchEnvironment(
  service: Pick<ManagedDataAccountService, 'environmentForAccount' | 'launchEnvironment'>,
  provider: ManagedDataAccountProvider,
  requestedAccountId: string | undefined
): Promise<Record<string, string>> {
  if (requestedAccountId === SYSTEM_DATA_ACCOUNT_RESUME_ID) {
    return {}
  }
  if (requestedAccountId) {
    try {
      return await service.environmentForAccount(provider, requestedAccountId)
    } catch (error) {
      if (!(error instanceof ManagedAccountNotFoundError)) {
        throw error
      }
    }
  }
  return service.launchEnvironment(provider)
}

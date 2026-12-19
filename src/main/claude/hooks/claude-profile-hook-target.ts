import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { AgentHookInstallStatus } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { getConfigPath, type ClaudeCompatibleHookSettings } from './hook-settings'

async function sameFile(left: string, right: string): Promise<boolean> {
  if (resolve(left) === resolve(right)) {
    return true
  }
  try {
    // Compare file identity to catch symlinks and case aliases.
    const [leftStats, rightStats] = await Promise.all([
      stat(left, { bigint: true }),
      stat(right, { bigint: true })
    ])
    return leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino
  } catch (error) {
    // Treat uncertain filesystem errors as aliases to avoid editing default-home hooks.
    return !isDefinitiveAbsence(error)
  }
}

export async function refuseProfileAtDefaultHome(
  service: { agent: AgentHookInstallStatus['agent']; settings: ClaudeCompatibleHookSettings },
  configDir: string | undefined
): Promise<AgentHookInstallStatus | null> {
  if (configDir === undefined) {
    return null
  }
  const configPath = getConfigPath(service.settings, configDir)
  const defaultSettings = new Set([
    getConfigPath(service.settings),
    getConfigPath(service.settings, join(homedir(), service.settings.configDirName))
  ])
  for (const path of defaultSettings) {
    if ((await sameFile(configDir, dirname(path))) || (await sameFile(configPath, path))) {
      return {
        agent: service.agent,
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Profile settings resolve to the default home'
      }
    }
  }
  return null
}

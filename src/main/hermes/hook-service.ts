import { rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { SFTPWrapper } from 'ssh2'

import type { AgentLaunchProfileSettings } from '../../shared/agent-launch/choices/tui-agent-launch-defaults'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { hermesProfileRoot } from '../../shared/agent-launch/startup/hermes-profile'
import type { ManagedAgentHookInstallOptions } from '../agent-hooks/installation/managed-agent-hook-registry'

import {
  type HermesConfig,
  getConfigEnablement,
  installMioStatusContent,
  refreshProfileMioStatusContent,
  removeMioStatusContent
} from './hermes-config-yaml'
import { hermesSettingsHome, hermesSettingsProfileHome } from './hermes-arguments-profile'
import { ensureHermesGatewayPluginCurrent } from './hermes-gateway-plugin-currency'
import { getHermesHomeAsync, resolveHermesActiveProfileHome } from './hermes-default-home'
import {
  getConfigPath,
  getPluginDir,
  getPluginFilesState,
  listManagedProfileHomes,
  readConfigFile,
  writeConfigFile,
  writePluginFiles
} from './hermes-home-filesystem'
import { installHermesHooksRemote } from './hermes-remote-hook-install'

async function buildStatus(
  configPath: string,
  config: HermesConfig
): Promise<AgentHookInstallStatus> {
  const pluginFiles = await getPluginFilesState()
  const enablement = getConfigEnablement(config)
  const details = [
    pluginFiles.detail,
    enablement.detail,
    !enablement.enabled ? 'mio-status is not enabled in Hermes config.yaml' : null,
    enablement.disabled ? 'mio-status is disabled in Hermes config.yaml' : null
  ].filter((detail): detail is string => Boolean(detail))

  let state: AgentHookInstallState
  if (!pluginFiles.present && !enablement.enabled) {
    state = 'not_installed'
  } else if (
    pluginFiles.present &&
    pluginFiles.managed &&
    enablement.enabled &&
    !enablement.disabled
  ) {
    state = 'installed'
  } else {
    state = 'partial'
  }

  return {
    agent: 'hermes',
    state,
    configPath,
    managedHooksPresent: pluginFiles.present && pluginFiles.managed,
    detail: state === 'installed' || state === 'not_installed' ? null : details.join('; ')
  }
}

type HermesHomes = { processHome: string; launchHome: string; roots: string[] }

/** This process's Hermes home, and the roots whose homes Mio's copies serve: its own, and the one
 *  the settings' launch env pins (a HERMES_HOME inside `profiles/` belongs to its root). */
function hermesHomesForSettings(
  settings: AgentLaunchProfileSettings,
  processHome: string
): HermesHomes {
  const launchHome = hermesSettingsHome(settings, processHome)
  return {
    processHome,
    launchHome,
    roots: [...new Set([processHome, launchHome].map(hermesProfileRoot))]
  }
}

// Why: each named profile loads plugins and client_env_passthrough from its own home, so a copy there must track Mio's.
// A failed write must not leave mio-status enabled without its plugin: install writes the plugin
// before the config, remove takes it out after.
async function updateManagedProfiles(
  homes: HermesHomes,
  update: (content: string | null, wanted: boolean) => { content: string | null },
  plugin: {
    beforeConfig?: (pluginDir: string) => void | Promise<void>
    afterConfig?: (pluginDir: string) => void | Promise<void>
  },
  wanted: ReadonlySet<string> = new Set()
): Promise<void> {
  for (const home of await listManagedProfileHomes(homes.roots, wanted)) {
    // The process's own home takes the full install, not a profile refresh.
    if (resolve(home) === resolve(homes.processHome)) {
      continue
    }
    try {
      const configPath = await getConfigPath(home)
      const parsed = await readConfigFile(configPath)
      const next = parsed.ok ? update(parsed.content, wanted.has(home)) : { content: null }
      if (!parsed.ok || next.content === null) {
        continue
      }
      const pluginDir = await getPluginDir(home)
      await plugin.beforeConfig?.(pluginDir)
      if (next.content !== parsed.content) {
        await writeConfigFile(configPath, next.content)
      }
      await plugin.afterConfig?.(pluginDir)
    } catch (error) {
      console.warn(`[hermes] skipped profile ${home}:`, error)
    }
  }
}

/** A gateway already running keeps the plugin it loaded, so the one just written reaches its tools only after a reload. */
function reloadStaleGateway(home: string): void {
  void ensureHermesGatewayPluginCurrent(home).then(
    (state) => {
      if (state === 'stale') {
        console.warn(`[hermes] the gateway for ${home} still runs an older Mio plugin`)
      }
    },
    (error: unknown) => console.warn(`[hermes] could not check the gateway for ${home}:`, error)
  )
}

export class HermesHookService {
  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = await getConfigPath()
    const parsed = await readConfigFile(configPath)
    if (!parsed.ok) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: (await getPluginFilesState()).managed,
        failureKind: parsed.failureKind,
        detail: `Could not parse Hermes config.yaml: ${parsed.detail}`
      }
    }
    return buildStatus(configPath, parsed.config)
  }

  async install(options?: ManagedAgentHookInstallOptions): Promise<AgentHookInstallStatus> {
    const settings = options?.launchSettings ?? {}
    const homes = hermesHomesForSettings(settings, await getHermesHomeAsync())
    // A launch runs its home's sticky profile, or the live one its Arguments select.
    const launchedHomes = await Promise.all([
      ...[...new Set([homes.processHome, homes.launchHome])].map(resolveHermesActiveProfileHome),
      hermesSettingsProfileHome(hermesProfileRoot(homes.launchHome), settings)
    ])
    // A disable that removed the hooks during the await must not be undone by this write.
    if (options?.shouldContinue?.() === false) {
      return this.getStatus()
    }
    const configPath = await getConfigPath(homes.processHome)
    const pluginFiles = await getPluginFilesState()
    const parsed = await readConfigFile(configPath)
    if (!parsed.ok) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: pluginFiles.managed,
        failureKind: parsed.failureKind,
        detail: `Could not parse Hermes config.yaml: ${parsed.detail}`
      }
    }

    if (pluginFiles.error) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: pluginFiles.detail
      }
    }
    if (pluginFiles.unmanaged) {
      return buildStatus(configPath, parsed.config)
    }

    const next = installMioStatusContent(parsed.content)
    if (next.content === null) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: pluginFiles.managed,
        detail: `Could not update Hermes config.yaml: ${next.detail ?? 'unknown error'}`
      }
    }
    await writePluginFiles()
    if (next.content !== parsed.content) {
      await writeConfigFile(configPath, next.content)
    }
    reloadStaleGateway(dirname(configPath))
    // A root's chats and bots run its active profile, which loads only its own plugins.
    await updateManagedProfiles(
      homes,
      refreshProfileMioStatusContent,
      {
        beforeConfig: writePluginFiles,
        afterConfig: (pluginDir) => reloadStaleGateway(dirname(dirname(pluginDir)))
      },
      new Set(launchedHomes.flatMap((home) => (home ? [home] : [])))
    )
    return this.getStatus()
  }

  installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    return installHermesHooksRemote(sftp, remoteHome)
  }

  async remove(
    options?: Pick<ManagedAgentHookInstallOptions, 'launchSettings'>
  ): Promise<AgentHookInstallStatus> {
    const configPath = await getConfigPath()
    const parsed = await readConfigFile(configPath)
    if (!parsed.ok) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: (await getPluginFilesState()).managed,
        failureKind: parsed.failureKind,
        detail: `Could not parse Hermes config.yaml: ${parsed.detail}`
      }
    }
    const next = removeMioStatusContent(parsed.content)
    if (next.content === null) {
      return {
        agent: 'hermes',
        state: 'error',
        configPath,
        managedHooksPresent: (await getPluginFilesState()).managed,
        detail: `Could not update Hermes config.yaml: ${next.detail ?? 'unknown error'}`
      }
    }
    if (next.content !== parsed.content) {
      await writeConfigFile(configPath, next.content)
    }
    const pluginDir = await getPluginDir()
    if ((await getPluginFilesState(pluginDir)).managed) {
      await rm(pluginDir, { recursive: true, force: true })
    }
    await updateManagedProfiles(
      hermesHomesForSettings(options?.launchSettings ?? {}, await getHermesHomeAsync()),
      removeMioStatusContent,
      {
        afterConfig: (dir) => rm(dir, { recursive: true, force: true })
      }
    )
    return this.getStatus()
  }
}

export const hermesHookService = new HermesHookService()

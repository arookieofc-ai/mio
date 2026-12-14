import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'

import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../agent-hooks/installation/remote/hook-text-files-remote'
import { writeFileDurableIfCurrent } from '../filesystem/durable-file-write'
import { getAmpPluginSource } from './agent-status-plugin-source'
import {
  getPluginPath,
  getRemotePluginPath,
  isManagedPlugin,
  readLocalPluginState,
  statusFromState
} from './managed-plugin-install-status'

async function writeTextFileAtomic(
  filePath: string,
  content: string,
  isCurrent: () => boolean = () => true
): Promise<void> {
  const dir = dirname(filePath)
  await mkdir(dir, { recursive: true })
  try {
    if ((await readFile(filePath, 'utf-8')) === content) {
      return
    }
  } catch {}

  await writeFileDurableIfCurrent(
    join(dir, `.${Date.now()}-${randomUUID()}.tmp`),
    filePath,
    content,
    isCurrent
  )
}

export class AmpHookService {
  async getStatus(): Promise<AgentHookInstallStatus> {
    const pluginPath = getPluginPath()
    return statusFromState(pluginPath, await readLocalPluginState(pluginPath))
  }

  async install(options?: { shouldContinue?: () => boolean }): Promise<AgentHookInstallStatus> {
    const pluginPath = getPluginPath()
    const state = await readLocalPluginState(pluginPath)
    if (state.kind === 'unmanaged' || state.kind === 'error') {
      return statusFromState(pluginPath, state)
    }
    await writeTextFileAtomic(pluginPath, getAmpPluginSource(), options?.shouldContinue)
    return await this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remotePluginPath = getRemotePluginPath(remoteHome)
    try {
      const existing = await readTextFileRemote(sftp, remotePluginPath)
      if (existing !== null && !isManagedPlugin(existing)) {
        return statusFromState(remotePluginPath, { kind: 'unmanaged' })
      }
      await writeTextFileRemoteAtomic(sftp, remotePluginPath, getAmpPluginSource())
      return {
        agent: 'amp',
        state: 'installed',
        configPath: remotePluginPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (error) {
      return {
        agent: 'amp',
        state: 'error',
        configPath: remotePluginPath,
        managedHooksPresent: false,
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const pluginPath = getPluginPath()
    const state = await readLocalPluginState(pluginPath)
    if (state.kind === 'managed') {
      await unlink(pluginPath)
      return await this.getStatus()
    }
    return statusFromState(pluginPath, state)
  }
}

export const ampHookService = new AmpHookService()

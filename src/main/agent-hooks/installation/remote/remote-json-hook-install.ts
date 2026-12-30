import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallStatus,
  AgentHookTarget
} from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { HooksConfig } from '../configuration/hook-config-schema'
import { hooksJsonErrorStatus } from '../configuration/hooks-json-read'
import {
  readHooksJsonRemoteWithRaw,
  writeHooksJsonRemote
} from '../configuration/hooks-json-remote'
import { writeManagedScriptRemote } from '../scripts/managed-script-write-remote'

const MAX_REMOTE_INSTALL_CAS_ATTEMPTS = 3

export async function installRemoteJsonHooks(
  sftp: SFTPWrapper,
  options: {
    agent: AgentHookTarget
    configPath: string
    scriptPath: string
    parseFailure: string
    configure: (config: HooksConfig, raw: string | null) => HooksConfig
    script: () => string
  }
): Promise<AgentHookInstallStatus> {
  const { agent, configPath, scriptPath, parseFailure, configure, script } = options
  const errorStatus = (detail: string): AgentHookInstallStatus => ({
    agent,
    state: 'error',
    configPath,
    managedHooksPresent: false,
    detail
  })
  try {
    let scriptsWritten = false
    for (let attempt = 0; attempt < MAX_REMOTE_INSTALL_CAS_ATTEMPTS; attempt++) {
      const { config, raw, unparsable } = await readHooksJsonRemoteWithRaw(sftp, configPath)
      if (!config) {
        return hooksJsonErrorStatus(agent, configPath, parseFailure, unparsable)
      }
      if (!scriptsWritten) {
        await writeManagedScriptRemote(sftp, scriptPath, script())
        scriptsWritten = true
      }
      const nextConfig = configure(config, raw)
      const wrote = await writeHooksJsonRemote(sftp, configPath, nextConfig, { computedFrom: raw })
      if (wrote) {
        return { agent, state: 'installed', configPath, managedHooksPresent: true, detail: null }
      }
    }
    return errorStatus(`${configPath} kept changing while Mio updated it`)
  } catch (error) {
    return errorStatus(error instanceof Error ? error.message : String(error))
  }
}

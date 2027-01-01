import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { createManagedCommandMatcher } from '../../../agent-hooks/installation/commands/managed-hook-command-matching'
import { wrapPosixHookCommand } from '../../../agent-hooks/installation/commands/posix-hook-command'
import {
  readHooksJsonRemote,
  writeHooksJsonRemote
} from '../../../agent-hooks/installation/configuration/hooks-json-remote'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../../../agent-hooks/installation/remote/hook-text-files-remote'
import { writeManagedScriptRemote } from '../../../agent-hooks/installation/scripts/managed-script-write-remote'
import { assertLoadableHookTrustConfig } from '../../trust/toml/config-toml-trust'
import { upsertHookTrustContent as upsertHookTrustEntriesInContent } from '../../trust/toml/config-toml-hook-trust-edit'
import { wrapReadablePosixHookCommand } from '../definitions/codex-hook-definition'
import { getManagedScript } from '../definitions/codex-hook-script'
import { codexHookStatus } from '../definitions/codex-hook-install-status'
import { installCodexHookEvents, stripRetiredCodexHookEvents } from './codex-managed-hook-events'

export async function installCodexHooksRemote(
  sftp: SFTPWrapper,
  remoteHome: string,
  options?: { codexHomeDir?: string; deferTrustUntilConfigToml?: boolean }
): Promise<AgentHookInstallStatus> {
  const codexHomeBase =
    options?.codexHomeDir?.replace(/\/$/, '') ?? `${remoteHome.replace(/\/$/, '')}/.codex`
  const remoteConfigPath = `${codexHomeBase}/hooks.json`
  const remoteTomlPath = `${codexHomeBase}/config.toml`
  // WSL must match runtime script paths/commands to avoid trust-key races; SSH uses guest-home scripts.
  const redirectedCodexHome = options?.codexHomeDir?.replace(/\/$/, '')
  const remoteScriptPath = redirectedCodexHome
    ? `${redirectedCodexHome}/.mio/agent-hooks/codex-hook.sh`
    : `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/codex-hook.sh`
  try {
    const config = await readHooksJsonRemote(sftp, remoteConfigPath)
    if (!config) {
      return codexHookStatus(
        remoteConfigPath,
        'error',
        false,
        'Could not parse remote Codex hooks.json'
      )
    }

    const command = redirectedCodexHome
      ? wrapReadablePosixHookCommand(remoteScriptPath)
      : wrapPosixHookCommand(remoteScriptPath)
    const nextHooks = { ...config.hooks }
    const isManagedCommand = createManagedCommandMatcher('codex-hook.sh')
    stripRetiredCodexHookEvents(nextHooks, isManagedCommand)
    const trustEntries = installCodexHookEvents(
      nextHooks,
      isManagedCommand,
      command,
      remoteConfigPath,
      {
        kind: 'remote',
        redirected: Boolean(redirectedCodexHome)
      }
    )

    config.hooks = nextHooks
    // Write scripts/settings before trust so partial writes cannot approve a missing script.
    // SSH scripts use POSIX syntax even on Windows hosts.
    await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
    // Preserve other managers' metadata in the user's remote hooks.json.
    await writeHooksJsonRemote(sftp, remoteConfigPath, { ...config, hooks: nextHooks })
    try {
      for (let attempt = 0; ; attempt++) {
        const existingTomlRaw = await readTextFileRemote(sftp, remoteTomlPath)
        if (existingTomlRaw === null && options?.deferTrustUntilConfigToml === true) {
          return codexHookStatus(
            remoteConfigPath,
            'installed',
            true,
            'Trust entries deferred until config.toml is seeded by the launch path'
          )
        }
        const existingToml = existingTomlRaw ?? ''
        const updatedToml = upsertHookTrustEntriesInContent(existingToml, trustEntries)
        if (updatedToml === existingToml) {
          break
        }
        assertLoadableHookTrustConfig(remoteTomlPath, existingToml, updatedToml)
        // A save after the read is kept; redo the edit on it.
        if (
          await writeTextFileRemoteAtomic(sftp, remoteTomlPath, updatedToml, {
            computedFrom: existingTomlRaw
          })
        ) {
          break
        }
        if (attempt === 2) {
          throw new Error(`${remoteTomlPath} kept changing while Mio updated it`)
        }
      }
    } catch (error) {
      return codexHookStatus(
        remoteConfigPath,
        'error',
        true,
        `Hooks installed but trust entries could not be written: ${
          error instanceof Error ? error.message : String(error)
        }. Run /hooks in Codex on the remote host to approve.`
      )
    }

    return codexHookStatus(remoteConfigPath, 'installed', true)
  } catch (err) {
    return codexHookStatus(
      remoteConfigPath,
      'error',
      false,
      err instanceof Error ? err.message : String(err)
    )
  }
}

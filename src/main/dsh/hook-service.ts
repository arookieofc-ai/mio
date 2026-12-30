import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { SFTPWrapper } from 'ssh2'

import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { parseJsonOrNull } from '../../shared/json-stream/parse-json-or-null'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../agent-hooks/installation/remote/hook-text-files-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  buildPosixScrubSafeEnvRestoreLines,
  buildWindowsScrubSafeEnvRestoreLines
} from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import {
  applyManagedDshPatch,
  isDshPatchFileUnappendable,
  readManagedDshHooksConfigPath,
  removeManagedDshPatch
} from './dsh-home-patch'
import { describeDshProfilesMissingHookPackages } from './dsh-hook-packages'
import {
  buildDshManagedHooksFile,
  DSH_HOOK_EVENTS,
  getDshConfigPath,
  getDshHome,
  getDshManagedCommand,
  getDshManagedCommandMatcher,
  getDshManagedHooksPath,
  getDshManagedScriptPath,
  getDshRemoteConfigPath,
  getDshRemoteManagedCommand,
  getDshRemoteManagedHooksPath,
  readManagedDshHookEvents
} from './hook-settings'

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('dsh', target, {
    prefixes: {
      windows: buildWindowsScrubSafeEnvRestoreLines(),
      posix: buildPosixScrubSafeEnvRestoreLines()
    }
  })
}

/** Distinguish absent files ('') from unreadable files (null). */
async function readTextOrAbsent(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf-8')
  } catch (error) {
    return isDefinitiveAbsence(error) ? '' : null
  }
}

async function writePatchText(configPath: string, text: string): Promise<void> {
  await mkdir(dirname(configPath), { recursive: true })
  // Reuse atomic replacement and backups while preserving owner-only permissions.
  await writeHooksJsonAsync(configPath, {}, { serialized: text })
}

const FLOW_STYLE_DETAIL =
  'The DSH home patch is a flow-style sequence ([…]); rewrite it as a block sequence (one `- ` entry per line) so Mio can add its hooks without breaking it'

function status(
  configPath: string,
  state: AgentHookInstallState,
  detail: string | null,
  managedHooksPresent = false
): AgentHookInstallStatus {
  return { agent: 'dsh', state, configPath, managedHooksPresent, detail }
}

function unreadablePatch(configPath: string): AgentHookInstallStatus {
  return {
    ...status(configPath, 'error', 'Could not read the DSH home patch file'),
    failureKind: 'read'
  }
}

async function buildStatus(
  patchText: string,
  managedHooksPath: string,
  managedText: string | null,
  configPath: string
): Promise<AgentHookInstallStatus> {
  if (managedText === null) {
    return status(configPath, 'error', 'Could not read Mio managed hooks file')
  }
  // Check refusal first: an absent managed pointer would otherwise hide the actionable error.
  if (isDshPatchFileUnappendable(patchText)) {
    return status(configPath, 'error', FLOW_STYLE_DETAIL)
  }
  const pointer = readManagedDshHooksConfigPath(patchText)
  if (pointer !== managedHooksPath) {
    return status(
      configPath,
      'not_installed',
      pointer === undefined
        ? null
        : `The Mio patch block points at ${pointer}, not the Mio managed hooks file`
    )
  }
  const present = readManagedDshHookEvents(
    parseJsonOrNull(managedText),
    getDshManagedCommandMatcher()
  )
  const missing = DSH_HOOK_EVENTS.filter((event) => !present.has(event))
  if (missing.length === 0) {
    // Mio's files alone do not activate the row: DSH must also load the package it names.
    const packagesDetail = await describeDshProfilesMissingHookPackages(getDshHome())
    return status(
      configPath,
      packagesDetail === null ? 'installed' : 'partial',
      packagesDetail,
      true
    )
  }
  return present.size === 0
    ? status(configPath, 'not_installed', null)
    : status(configPath, 'partial', `Managed hook missing for events: ${missing.join(', ')}`, true)
}

/** DSH patch-layer and env-scrub constraints: docs/reference/dsh-harness-integration.md. */
export class DshHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getDshManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getDshConfigPath()
    const patchText = await readTextOrAbsent(configPath)
    if (patchText === null) {
      return unreadablePatch(configPath)
    }
    const managedHooksPath = getDshManagedHooksPath()
    return await buildStatus(
      patchText,
      managedHooksPath,
      await readTextOrAbsent(managedHooksPath),
      configPath
    )
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getDshConfigPath()
    const patchText = await readTextOrAbsent(configPath)
    if (patchText === null) {
      return unreadablePatch(configPath)
    }
    const scriptPath = getDshManagedScriptPath()
    const managedHooksPath = getDshManagedHooksPath()
    // Publish dependencies before the patch layer so it cannot reference missing files.
    await restoreManagedScript(scriptPath, getManagedScript())
    await writeHooksJsonAsync(
      managedHooksPath,
      { hooks: {} },
      { serialized: buildDshManagedHooksFile(getDshManagedCommand(scriptPath)) }
    )
    const nextText = applyManagedDshPatch(patchText, managedHooksPath)
    if (nextText === null) {
      return status(configPath, 'error', FLOW_STYLE_DETAIL)
    }
    if (nextText !== patchText) {
      await writePatchText(configPath, nextText)
    }
    return await this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remoteConfigPath = getDshRemoteConfigPath(remoteHome)
    const remoteScriptPath = `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/dsh-hook.sh`
    const remoteManagedHooksPath = getDshRemoteManagedHooksPath(remoteHome)
    try {
      const body = (await readTextFileRemote(sftp, remoteConfigPath)) ?? ''
      await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
      await writeTextFileRemoteAtomic(
        sftp,
        remoteManagedHooksPath,
        buildDshManagedHooksFile(getDshRemoteManagedCommand(remoteScriptPath))
      )
      const nextText = applyManagedDshPatch(body, remoteManagedHooksPath)
      if (nextText === null) {
        return status(remoteConfigPath, 'error', FLOW_STYLE_DETAIL)
      }
      await writeTextFileRemoteAtomic(sftp, remoteConfigPath, nextText)
      return status(remoteConfigPath, 'installed', null, true)
    } catch (err) {
      return status(remoteConfigPath, 'error', err instanceof Error ? err.message : String(err))
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getDshConfigPath()
    const patchText = await readTextOrAbsent(configPath)
    if (patchText === null) {
      return unreadablePatch(configPath)
    }
    const { text: nextText, changed } = removeManagedDshPatch(patchText)
    if (changed) {
      await writePatchText(configPath, nextText)
    }
    await rm(getDshManagedHooksPath(), { force: true })
    return await this.getStatus()
  }
}

export const dshHookService = new DshHookService()

import { access, rm, writeFile } from 'node:fs/promises'
import { writeManagedScript } from '../../agent-hooks/installation/scripts/managed-hook-script-write'
import type { HooksConfig } from '../../agent-hooks/installation/configuration/hook-config-schema'
import { getManagedStatusLineCommand, getManagedStatusLineScript } from './statusline-script'
import {
  applyManagedStatusLine,
  getStatusLineInstallMarkerPath,
  getStatusLineScriptFileName,
  getStatusLineScriptPath,
  getStatusLineSlotState,
  removeManagedStatusLine,
  type ClaudeCompatibleHookSettings
} from './hook-settings'

function fileExists(filePath: string): Promise<boolean> {
  return access(filePath).then(
    () => true,
    () => false
  )
}

// The marker distinguishes a user-deleted statusline from a first install.
export async function installClaudeManagedStatusLine(
  config: HooksConfig,
  settings: ClaudeCompatibleHookSettings
): Promise<HooksConfig> {
  const scriptFileName = getStatusLineScriptFileName(settings)
  const markerPath = getStatusLineInstallMarkerPath(settings)
  const slot = getStatusLineSlotState(config, scriptFileName)
  if (slot === 'user' || (slot === 'empty' && (await fileExists(markerPath)))) {
    return config
  }
  const scriptPath = getStatusLineScriptPath(settings)
  writeManagedScript(scriptPath, getManagedStatusLineScript('local'))
  const next = applyManagedStatusLine(
    config,
    getManagedStatusLineCommand(scriptPath),
    scriptFileName
  )
  try {
    await writeFile(markerPath, '')
  } catch {
    // Marker failure may cause a later user deletion to be reinstalled.
  }
  return next
}

// Older CLIs reject statusLine; clear the marker so an upgrade can reinstall it.
export async function retireClaudeManagedStatusLine(
  config: HooksConfig,
  settings: ClaudeCompatibleHookSettings
): Promise<HooksConfig> {
  const { config: next, changed } = removeManagedStatusLine(
    config,
    getStatusLineScriptFileName(settings)
  )
  if (changed) {
    try {
      await rm(getStatusLineInstallMarkerPath(settings), { force: true })
    } catch {
      // A stale marker can suppress reinstall after an upgrade.
    }
  }
  return next
}

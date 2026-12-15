import { join } from 'node:path'
import { observeAgentStateFile } from '../codex-path-observation'
import {
  recoverInterruptedGuardedFileOperation,
  writeFileAtomicallyIfUnchanged
} from '../../../filesystem/atomic-file-publication'
import { getMioManagedCodexHomePath, getSystemCodexHomePath } from '../homes/codex-home-paths'
import type { CodexSettingsPromotionHomes } from './config-settings-promotion'
import { observeCodexSettingsBaseline } from './config-settings-baseline'
import { applyMeasuredRuntimeOwnedConfig } from './codex-config-runtime-owned-values'
import { codexDaemonSocketPathExceedsLimit } from '../shared-server/codex-daemon-socket-path-guard'
import {
  guardSystemConfigForRuntimeMerge,
  prepareSystemConfigForFreshRuntimeMirror,
  prepareSystemConfigForRuntimeMirror,
  resolveCodexConfigMirrorHomes
} from './codex-config-mirror-source'
import { mergeSystemCodexConfigIntoRuntime } from './codex-config-mirror-merge'
import { RUNTIME_CONFIG_WRITE } from './codex-config-write-options'

/** One-way refresh for retained PTYs; promoting stale settings from this retired home could overwrite live config. */
export function syncSystemConfigIntoLegacySharedCodexHome(
  homes: CodexSettingsPromotionHomes = {
    runtimeHomePath: getMioManagedCodexHomePath(),
    systemHomePath: getSystemCodexHomePath()
  }
): void {
  const runtimeConfigPath = join(homes.runtimeHomePath, 'config.toml')
  recoverInterruptedGuardedFileOperation(runtimeConfigPath)
  const systemConfigObservation = observeAgentStateFile(join(homes.systemHomePath, 'config.toml'))
  if (systemConfigObservation.kind === 'indeterminate') {
    throw systemConfigObservation.error
  }
  const rawSystemConfig =
    systemConfigObservation.kind === 'present' ? systemConfigObservation.value : ''
  const runtimeConfigObservation = observeAgentStateFile(runtimeConfigPath)
  if (runtimeConfigObservation.kind === 'indeterminate') {
    throw runtimeConfigObservation.error
  }
  const runtimeConfigBeforeMirror =
    runtimeConfigObservation.kind === 'present' ? runtimeConfigObservation.value : null
  const daemonGuarded = codexDaemonSocketPathExceedsLimit(homes.runtimeHomePath)
  // A missing cloud-synced source does not prove the user cleared config.
  let mirroredRuntimeConfig = runtimeConfigBeforeMirror ?? ''
  if (rawSystemConfig.trim() !== '') {
    const realHomes = resolveCodexConfigMirrorHomes(homes)
    mirroredRuntimeConfig =
      runtimeConfigBeforeMirror !== null
        ? mergeSystemCodexConfigIntoRuntime(
            runtimeConfigBeforeMirror,
            guardSystemConfigForRuntimeMerge(
              prepareSystemConfigForRuntimeMirror(
                rawSystemConfig,
                realHomes.system,
                realHomes.runtime
              ),
              homes.runtimeHomePath,
              daemonGuarded
            ),
            realHomes,
            ...readLegacySharedHomeMcpOwnership(homes.runtimeHomePath)
          )
        : prepareSystemConfigForFreshRuntimeMirror(
            rawSystemConfig,
            realHomes.system,
            realHomes.runtime
          )
  }
  const nextRuntimeConfig = applyMeasuredRuntimeOwnedConfig(
    mirroredRuntimeConfig,
    homes.runtimeHomePath,
    runtimeConfigBeforeMirror,
    daemonGuarded
  )
  if ((runtimeConfigBeforeMirror ?? '') === nextRuntimeConfig) {
    return
  }
  // Compare before replacement so concurrent trust writes from retained Codex processes win.
  writeFileAtomicallyIfUnchanged(
    runtimeConfigPath,
    runtimeConfigBeforeMirror,
    nextRuntimeConfig,
    RUNTIME_CONFIG_WRITE
  )
}

// The last baseline identifies system-owned MCP servers; never advance it during this one-way refresh.
function readLegacySharedHomeMcpOwnership(
  runtimeHomePath: string
): [mirroredMcpServerNames: ReadonlySet<string>, mirroredMcpServerRoot: boolean] {
  const observation = observeCodexSettingsBaseline(runtimeHomePath)
  if (observation.kind === 'indeterminate') {
    throw new Error('Codex settings baseline could not be read')
  }
  return observation.kind === 'present'
    ? [observation.baseline.mcpServers, observation.baseline.mcpServerRoot]
    : [new Set(), true]
}

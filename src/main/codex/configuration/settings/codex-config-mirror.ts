import { readMcpServerTomlOwnership } from '../toml/config-toml-mcp-servers'
import { join } from 'node:path'
import { isNativeApiHome } from '../../../providers/accounts/native-api-home'
import { observeAgentStateFile } from '../codex-path-observation'
import { writeFileAtomicallyIfUnchanged } from '../../../filesystem/atomic-file-publication'
import { getMioManagedCodexHomePath, getSystemCodexHomePath } from '../homes/codex-home-paths'
import {
  promoteCodexRuntimeSettingsToSystem,
  snapshotCodexRuntimeSettingsBaseline,
  type CodexSettingsPromotionHomes,
  type CodexSettingsPromotionPlan
} from './config-settings-promotion'
import { readCodexSettingsBaseline } from './config-settings-baseline'
import { getCodexConfigSyncStatus, reportCodexConfigSyncOutcome } from './config-sync-stall'
import { preserveRuntimeConflictValues } from './codex-config-settings-preservation'
import {
  applyMeasuredRuntimeOwnedConfig,
  applyRuntimeOwnedConfig
} from './codex-config-runtime-owned-values'
import { codexDaemonSocketPathExceedsLimit } from '../shared-server/codex-daemon-socket-path-guard'
import {
  guardSystemConfigForRuntimeMerge,
  prepareSystemConfigForFreshRuntimeMirror,
  prepareSystemConfigForRuntimeMirror,
  resolveCodexConfigMirrorHomes
} from './codex-config-mirror-source'
import { mergeSystemCodexConfigIntoRuntime } from './codex-config-mirror-merge'
import { RUNTIME_CONFIG_WRITE } from './codex-config-write-options'

export { syncSystemConfigIntoLegacySharedCodexHome } from './codex-config-legacy-mirror'

export function syncSystemConfigIntoManagedCodexHome(
  homes: CodexSettingsPromotionHomes = {
    runtimeHomePath: getMioManagedCodexHomePath(),
    systemHomePath: getSystemCodexHomePath()
  }
): boolean {
  const result = mirrorSystemConfigIntoManagedCodexHome(homes)
  if (!result.ran) {
    // Long home paths still need the daemon guard when mirroring is skipped or stalled.
    ensureCodexDaemonSocketGuard(homes.runtimeHomePath)
  }
  return result.complete
}

/** A baseline failure prevents reuse without changing when the daemon guard is owed. */
function mirrorSystemConfigIntoManagedCodexHome(homes: CodexSettingsPromotionHomes): {
  ran: boolean
  complete: boolean
} {
  // Neither direction of sync may copy a custom provider across account boundaries.
  if (!homes.guestHome && isNativeApiHome(homes.runtimeHomePath)) {
    return { ran: false, complete: true }
  }
  // Promote in-chat changes before mirroring ~/.codex or this pass would revert them.
  const promotionPlan = promoteCodexRuntimeSettingsToSystem(homes)
  if (!promotionPlan) {
    // Preserve runtime/baseline for retry; promotion failures must report stalls without clearing the latch.
    const stalledStatus = getCodexConfigSyncStatus(homes)
    if (stalledStatus.state === 'stalled') {
      reportCodexConfigSyncOutcome(homes.runtimeHomePath, stalledStatus)
    }
    return { ran: false, complete: false }
  }
  let mirrorResult: CodexConfigMirrorResult
  try {
    mirrorResult = syncSystemConfigIntoManagedCodexHomeUnsafe(homes, promotionPlan)
  } catch (error) {
    // Latch mirror failures too, so the user sees their cause without repeated generic logging.
    reportCodexConfigSyncOutcome(homes.runtimeHomePath, getCodexConfigSyncStatus(homes), error)
    return { ran: false, complete: false }
  }
  if (mirrorResult.status === 'refused-indeterminate') {
    // Keep the baseline unchanged on indeterminate reads so unmirrored changes can retry.
    reportCodexConfigSyncOutcome(
      homes.runtimeHomePath,
      getCodexConfigSyncStatus(homes),
      mirrorResult.error
    )
    return { ran: false, complete: false }
  }
  if (mirrorResult.status === 'superseded') {
    // Keep the baseline: it must describe a config this pass published. The guard is still owed.
    return { ran: false, complete: false }
  }
  // The WSL guest reports the status it reads after the pass instead.
  if (!homes.guestHome) {
    reportCodexConfigSyncOutcome(homes.runtimeHomePath, getCodexConfigSyncStatus(homes))
  }
  if (mirrorResult.status === 'skipped-missing-source') {
    // Bootstrap seeded homes only; advancing an existing baseline would strand unmirrored changes.
    const seeded = !readCodexSettingsBaseline(homes.runtimeHomePath)
    const complete =
      !seeded || snapshotCodexRuntimeSettingsBaseline(homes.runtimeHomePath, promotionPlan)
    return { ran: true, complete }
  }
  // Advance the baseline only after mirroring so unpromoted changes remain eligible for retry.
  const complete = snapshotCodexRuntimeSettingsBaseline(homes.runtimeHomePath, {
    ...promotionPlan,
    conflicts: new Map(
      [...promotionPlan.conflicts].filter(([key]) => mirrorResult.preservedConflictKeys.has(key))
    ),
    // Missing marketplace/plugin tables in later source configs now count as removals.
    mirroredRegistrations: true,
    mirroredMcpServers: mirrorResult.mirroredMcpServerNames,
    mirroredMcpServerRoot: mirrorResult.mirroredMcpServerRoot
  })
  return { ran: true, complete }
}

export function ensureCodexDaemonSocketGuard(runtimeHomePath: string): void {
  try {
    const observation = observeAgentStateFile(join(runtimeHomePath, 'config.toml'))
    if (observation.kind !== 'indeterminate') {
      writeCodexDaemonSocketGuard(
        runtimeHomePath,
        observation.kind === 'present' ? observation.value : null
      )
    }
  } catch (error) {
    console.warn('[codex-config] Failed to apply the Codex daemon socket guard:', error)
  }
}

function writeCodexDaemonSocketGuard(runtimeHomePath: string, runtimeConfig: string | null): void {
  const guarded = applyRuntimeOwnedConfig(runtimeConfig ?? '', runtimeHomePath, runtimeConfig)
  if (guarded !== (runtimeConfig ?? '')) {
    writeFileAtomicallyIfUnchanged(
      join(runtimeHomePath, 'config.toml'),
      runtimeConfig,
      guarded,
      RUNTIME_CONFIG_WRITE
    )
  }
}

type CodexConfigMirrorResult =
  | { status: 'skipped-missing-source' }
  | { status: 'superseded' }
  | { status: 'refused-indeterminate'; error: unknown }
  | {
      status: 'mirrored'
      preservedConflictKeys: ReadonlySet<string>
      mirroredMcpServerNames: ReadonlySet<string>
      mirroredMcpServerRoot: boolean
    }

function syncSystemConfigIntoManagedCodexHomeUnsafe(
  homes: CodexSettingsPromotionHomes,
  promotionPlan: CodexSettingsPromotionPlan
): CodexConfigMirrorResult {
  const { runtimeHomePath, systemHomePath, guestHome } = homes
  const systemConfigPath = join(systemHomePath, 'config.toml')
  const runtimeConfigPath = join(runtimeHomePath, 'config.toml')
  // Distinguish unavailable paths from absent ones to avoid replacing an unreadable runtime as fresh.
  const systemConfigObservation = observeAgentStateFile(systemConfigPath)
  if (systemConfigObservation.kind === 'indeterminate') {
    return { status: 'refused-indeterminate', error: systemConfigObservation.error }
  }
  const runtimeConfigObservation = observeAgentStateFile(runtimeConfigPath)
  if (runtimeConfigObservation.kind === 'indeterminate') {
    return { status: 'refused-indeterminate', error: runtimeConfigObservation.error }
  }
  const runtimeConfig =
    runtimeConfigObservation.kind === 'present' ? runtimeConfigObservation.value : null
  // Refuse to mirror over a runtime save that landed after promotion read it; the next pass promotes it first.
  if (
    promotionPlan.observedRuntimeConfig !== undefined &&
    runtimeConfig !== promotionPlan.observedRuntimeConfig
  ) {
    return { status: 'superseded' }
  }
  const rawSystemConfig =
    systemConfigObservation.kind === 'present' ? systemConfigObservation.value : ''
  // Missing/blank cloud-synced configs may be unhydrated; preserve existing runtime settings.
  if (rawSystemConfig.trim() === '') {
    writeCodexDaemonSocketGuard(runtimeHomePath, runtimeConfig)
    return runtimeConfig !== null
      ? { status: 'skipped-missing-source' }
      : {
          status: 'mirrored',
          preservedConflictKeys: new Set(),
          mirroredMcpServerNames: new Set(),
          mirroredMcpServerRoot: false
        }
  }

  // A concurrent trust write wins whether the mirror is fresh or merged.
  const commitMirror = (next: string): boolean =>
    writeFileAtomicallyIfUnchanged(runtimeConfigPath, runtimeConfig, next, RUNTIME_CONFIG_WRITE)
  const realHomes = resolveCodexConfigMirrorHomes(homes)
  const resourceLinkHome = guestHome ? undefined : realHomes.runtime
  if (runtimeConfig === null) {
    const freshRuntimeConfig = applyRuntimeOwnedConfig(
      prepareSystemConfigForFreshRuntimeMirror(rawSystemConfig, realHomes.system, resourceLinkHome),
      runtimeHomePath,
      null
    )
    const ownership = readMcpServerTomlOwnership(freshRuntimeConfig)
    if (!commitMirror(freshRuntimeConfig)) {
      return { status: 'superseded' }
    }
    return {
      status: 'mirrored',
      preservedConflictKeys: new Set(),
      mirroredMcpServerNames: ownership.names,
      mirroredMcpServerRoot: ownership.ownsRoot
    }
  }

  const daemonGuarded = codexDaemonSocketPathExceedsLimit(runtimeHomePath)
  const systemConfig = guardSystemConfigForRuntimeMerge(
    prepareSystemConfigForRuntimeMirror(rawSystemConfig, realHomes.system, resourceLinkHome),
    runtimeHomePath,
    daemonGuarded
  )
  const { names: mirroredMcpServerNames, ownsRoot: mirroredMcpServerRoot } =
    readMcpServerTomlOwnership(systemConfig)
  const preserved = preserveRuntimeConflictValues(
    mergeSystemCodexConfigIntoRuntime(
      runtimeConfig,
      systemConfig,
      realHomes,
      promotionPlan.mirroredMcpServers,
      promotionPlan.mirroredMcpServerRoot
    ),
    promotionPlan.runtimeValuesToPreserve
  )
  const nextRuntimeConfig = applyMeasuredRuntimeOwnedConfig(
    preserved.content,
    runtimeHomePath,
    runtimeConfig,
    daemonGuarded
  )
  if (nextRuntimeConfig !== runtimeConfig && !commitMirror(nextRuntimeConfig)) {
    return { status: 'superseded' }
  }
  return {
    status: 'mirrored',
    preservedConflictKeys: preserved.keys,
    mirroredMcpServerNames,
    mirroredMcpServerRoot
  }
}

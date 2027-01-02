import { errorStatus } from '../../../agent-hooks/installation/managed-agent-hook-status-report'
import { win32 as pathWin32 } from 'node:path'
import type { AgentHookInstallStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  createManagedCommandMatcher,
  stripManagedHookEntries
} from '../../../agent-hooks/installation/commands/managed-hook-command-matching'
import { writeManagedScript } from '../../../agent-hooks/installation/scripts/managed-hook-script-write'
import { readHooksJsonWithRaw } from '../../../agent-hooks/installation/configuration/hooks-json-read'
import { upsertHookTrustEntries } from '../../trust/toml/config-toml-trust'
import '../../trust/identity/codex-trust-identity'
import {
  wrapReadablePosixHookCommand,
  writeCodexHooksJson
} from '../definitions/codex-hook-definition'
import { grantManagedCodexHookTrust } from '../../trust/grants/codex-hook-trust-grant'
import { codexHookStatus, codexHooksReadError } from '../definitions/codex-hook-install-status'
import { installCodexHookEvents, stripRetiredCodexHookEvents } from './codex-managed-hook-events'

import {
  type CodexManagedTrustGrantPlan,
  removeSelfComputedTrustBeforeGrant
} from '../../trust/grants/codex-managed-trust-grant-plan'
import { getManagedScript } from '../definitions/codex-hook-script'
import {
  removeStaleWslRuntimeManagedHookTrustEntries,
  removeWslRuntimeManagedHookTrustEntries
} from '../../trust/hooks/codex-hook-trust-cleanup'
import { readCodexTrustGrantLedgerHomeForReconciliation } from '../../trust/grants/codex-managed-trust-reconciliation'
import { runExclusivelyForCodexTrustConfig } from '../../trust/toml/codex-trust-config-mutation-queue'
import type {
  CodexWslRuntimeHookInstallPlan,
  WslCanonicalPathSettlement
} from './codex-wsl-hook-install-plan'
import { blockedWslDistroForPath } from '../../../wsl/filesystem/wsl-unc-access-gate'

/** True when touching the distro's `\\wsl.localhost` files now would start it (E9); a user act passes. */
export async function isWslHookDistroBlocked(distro: string): Promise<boolean> {
  return (await blockedWslDistroForPath('', distro)) !== null
}

/** A WSL home whose install was skipped because its distro is stopped; the relay installs later. */
export function skippedWslHookInstallStatus(runtimeHomePath: string): AgentHookInstallStatus {
  return codexHookStatus(
    pathWin32.join(runtimeHomePath, 'hooks.json'),
    'not_installed',
    false,
    'The WSL distro is not running; Mio installs these hooks once it runs.'
  )
}

/**
 * Serialize clear/grant/fallback per file so concurrent pane launches cannot interleave trust writes.
 * Null: skipped, because the distro is stopped and its UNC files would start it.
 */
export function installManagedHooksIntoWslRuntime(
  plan: CodexWslRuntimeHookInstallPlan
): Promise<AgentHookInstallStatus | null> {
  return runExclusivelyForCodexTrustConfig(plan.tomlPath, () =>
    installManagedHooksIntoWslRuntimeExclusively(plan)
  )
}

async function installManagedHooksIntoWslRuntimeExclusively(
  plan: CodexWslRuntimeHookInstallPlan
): Promise<AgentHookInstallStatus | null> {
  // Checked inside the queue, right before the first UNC read: a stop while queued must skip.
  if (await isWslHookDistroBlocked(plan.wslDistro)) {
    return null
  }
  const { config, unparsable } = readHooksJsonWithRaw(plan.configPath)
  if (!config) {
    return codexHooksReadError(plan.configPath, unparsable)
  }

  const isManagedCommand = createManagedCommandMatcher('codex-hook.sh')
  const command = wrapReadablePosixHookCommand(plan.commandScriptPath)
  const nextHooks = { ...config.hooks }
  stripRetiredCodexHookEvents(nextHooks, isManagedCommand)
  const trustEntries = installCodexHookEvents(
    nextHooks,
    isManagedCommand,
    command,
    plan.trustConfigPath,
    {
      kind: 'wsl'
    }
  )

  config.hooks = nextHooks
  writeManagedScript(plan.scriptPath, getManagedScript('posix'))
  writeCodexHooksJson(plan.configPath, nextHooks)
  try {
    const runtimeHomePath = pathWin32.dirname(plan.tomlPath)
    // Save the old ledger before re-grant replaces proof of stale canonical-path key ownership.
    const previousLedgerHome = readCodexTrustGrantLedgerHomeForReconciliation(runtimeHomePath)
    // Clean before RPC: host writes after verification can invalidate Codex's grant.
    removeStaleWslRuntimeManagedHookTrustEntries(
      plan.tomlPath,
      trustEntries,
      previousLedgerHome ? [previousLedgerHome] : []
    )
    const grantPlan: CodexManagedTrustGrantPlan = {
      runtimeHomePath,
      tomlPath: plan.tomlPath,
      managedCommand: command,
      managedEntries: trustEntries,
      // Use the distro's Codex as hash authority, matching the pane's runtime.
      host: { kind: 'wsl', distro: plan.wslDistro, linuxRuntimeHome: plan.linuxRuntimeHome }
    }
    // Fallback restores computed trust if the session fails.
    const grant = await grantManagedCodexHookTrust(grantPlan, () =>
      removeSelfComputedTrustBeforeGrant(grantPlan)
    )
    // The distro may have stopped during the hash wait; the fallback write would start it again.
    // hooks.json is already written, so report the missing trust rather than a clean skip.
    if (grant.lane === 'fallback' && (await isWslHookDistroBlocked(plan.wslDistro))) {
      return codexHookStatus(
        plan.configPath,
        'error',
        true,
        'Hooks installed but trust is pending: the WSL distro stopped before Mio could write it. Mio writes it once the distro runs.'
      )
    }
    if (grant.lane === 'fallback') {
      // Upsert only Mio's entries to preserve user approvals not rebuilt here.
      upsertHookTrustEntries(plan.tomlPath, trustEntries)
    }
  } catch (error) {
    const failure = errorStatus('codex', error)
    return {
      ...failure,
      configPath: failure.configPath || plan.tomlPath,
      managedHooksPresent: true,
      detail: `Hooks installed but trust entries could not be written: ${failure.detail}. Run /hooks in Codex to approve.`
    }
  }

  return codexHookStatus(plan.configPath, 'installed', true)
}

export function refreshWslRuntimeUserHooks(
  plan: CodexWslRuntimeHookInstallPlan
): AgentHookInstallStatus {
  const { config, unparsable } = readHooksJsonWithRaw(plan.configPath)
  if (!config) {
    return codexHooksReadError(plan.configPath, unparsable)
  }

  const isManagedCommand = createManagedCommandMatcher('codex-hook.sh')
  const nextHooks = { ...config.hooks }
  stripManagedHookEntries(nextHooks, isManagedCommand)
  writeCodexHooksJson(plan.configPath, nextHooks)
  removeWslRuntimeManagedHookTrustEntries(plan)
  try {
    // Mount roots may have changed; cleanup must include earlier source paths.
    removeStaleWslRuntimeManagedHookTrustEntries(plan.tomlPath, [])
  } catch (error) {
    console.warn('[codex-hook-service] failed to clean stale WSL trust entries', error)
  }
  return codexHookStatus(plan.configPath, 'not_installed', false)
}

// Transport failures preserve trust; confirmed absence revokes only without a successful install.
export function getWslHookReconciliationAction(args: {
  settlement: WslCanonicalPathSettlement
  isCurrentGeneration: boolean
  installedTrustConfigPath: string | null
  resolvedTrustConfigPath: string | null
  /** Whether this generation's primary install wrote trust. */
  installSucceeded: boolean
}): 'none' | 'remove' | 'reinstall' {
  if (!args.isCurrentGeneration) {
    return 'none'
  }
  if (args.settlement.status === 'missing') {
    // A successful trust write disproves a missing-home probe; preserve the launch's fresh grant.
    return args.installSucceeded ? 'none' : 'remove'
  }
  if (
    args.settlement.status !== 'resolved' ||
    !args.resolvedTrustConfigPath ||
    args.resolvedTrustConfigPath === args.installedTrustConfigPath
  ) {
    return 'none'
  }
  return 'reinstall'
}

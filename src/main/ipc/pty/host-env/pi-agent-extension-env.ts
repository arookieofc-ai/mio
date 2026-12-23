import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { PiAgentKind } from '../../../../shared/agent-launch/catalog/pi-agent-kind'
import { restoreOrStripOverlayEnv } from '../../../../shared/agent-launch/startup/agent-overlay-env'
import type { PtyHookSelection } from '../../../agent-hooks/installation/agent-hook-host-settings'
import { piTitlebarExtensionService } from '../../../pi/managed-extensions/titlebar-extension-service'
import {
  clearPiAgentShadowEnv,
  exposePiManagedExtensionEnv,
  resolvePiAgentSourceDir,
  resolveScopedPiAgentSourceDir
} from './pi-agent'
import type { BuildPtyHostEnvOptions } from './types'

export type PiAgentExtensionLaunch = {
  piAgentKind: PiAgentKind
  explicitPiAgentKind: PiAgentKind | null
  launchCommandHint: string | undefined
}

/** Preserve the user's Pi config/session root; install only Mio-owned extension files. */
export async function applyPiAgentExtensionEnv(
  id: string,
  baseEnv: Record<string, string>,
  opts: BuildPtyHostEnvOptions & PtyHookSelection,
  { piAgentKind, explicitPiAgentKind, launchCommandHint }: PiAgentExtensionLaunch
): Promise<void> {
  const { allowLocalHook, disabledTuiAgents } = opts
  const hasLaunchCommand =
    typeof launchCommandHint === 'string' && launchCommandHint.trim().length > 0
  const shouldPrepareOmpShadow = piAgentKind === 'omp' || !hasLaunchCommand
  // Pi/OMP source shadows are agent-scoped to avoid cross-agent extension state.
  const preexistingOmpAgentDir =
    piAgentKind === 'omp'
      ? resolvePiAgentSourceDir(baseEnv, 'omp')
      : resolveScopedPiAgentSourceDir(baseEnv, 'omp')
  const preexistingPrimeAgentDir =
    piAgentKind === 'prime-agent'
      ? resolvePiAgentSourceDir(baseEnv, 'prime-agent')
      : resolveScopedPiAgentSourceDir(baseEnv, 'prime-agent')

  if (!opts.agentStatusHooksEnabled && !opts.awaitingHookDecision) {
    // Nested PTYs must not inherit another agent's source/overlay state.
    restoreOrStripOverlayEnv(baseEnv, {
      primary: 'PI_CODING_AGENT_DIR',
      overlay: 'MIO_PI_CODING_AGENT_DIR',
      source: 'MIO_PI_SOURCE_AGENT_DIR'
    })
    restoreOrStripOverlayEnv(baseEnv, {
      primary: 'PI_CODING_AGENT_DIR',
      overlay: 'MIO_OMP_CODING_AGENT_DIR',
      source: 'MIO_OMP_SOURCE_AGENT_DIR'
    })
    if (shouldPrepareOmpShadow) {
      Object.assign(baseEnv, piTitlebarExtensionService.buildFreshOmpEnv())
    }
    delete baseEnv.MIO_OMP_STATUS_EXTENSION
    delete baseEnv.MIO_PRIME_AGENT_SOURCE_AGENT_DIR
    delete baseEnv.MIO_PRIME_AGENT_STATUS_EXTENSION
    return
  }

  clearPiAgentShadowEnv(baseEnv, 'pi')
  clearPiAgentShadowEnv(baseEnv, 'omp')
  clearPiAgentShadowEnv(baseEnv, 'prime-agent')
  // Bare shells must not create agent homes; use existing Pi/OMP directories or userData for OMP status (#10196).
  if (piAgentKind === 'pi' && isTuiAgentEnabled('pi', disabledTuiAgents)) {
    const piEnv = await piTitlebarExtensionService.buildPtyEnv(
      id,
      resolvePiAgentSourceDir(baseEnv, 'pi'),
      'pi',
      {
        materializeDefaultHome: explicitPiAgentKind === 'pi',
        includeStatusExtension: allowLocalHook?.('pi'),
        cliOnPath: opts.agentsOnPath?.has('pi') === true
      }
    )
    Object.assign(baseEnv, piEnv)
    exposePiManagedExtensionEnv(baseEnv, 'pi', piEnv)
  }

  if (shouldPrepareOmpShadow && isTuiAgentEnabled('omp', disabledTuiAgents)) {
    const ompEnv = await piTitlebarExtensionService.buildPtyEnv(id, preexistingOmpAgentDir, 'omp', {
      materializeDefaultHome: explicitPiAgentKind === 'omp',
      includeStatusExtension: allowLocalHook?.('omp'),
      bareWslShell: opts.isWsl && explicitPiAgentKind !== 'omp',
      cliOnPath: opts.agentsOnPath?.has('omp') === true,
      // WSL loads the host-rooted managed extension through drvfs; guest storage stays separate.
      ...(opts.isWsl
        ? { configDirName: '.omp' }
        : baseEnv.PI_CONFIG_DIR !== undefined
          ? { configDirName: baseEnv.PI_CONFIG_DIR }
          : {})
    })
    Object.assign(baseEnv, ompEnv)
    exposePiManagedExtensionEnv(baseEnv, 'omp', ompEnv)
  } else if (shouldPrepareOmpShadow) {
    // Keep guarded OMP launches supplied with a fresh config even when its
    // managed status extension is disabled.
    Object.assign(baseEnv, piTitlebarExtensionService.buildFreshOmpEnv())
  }

  if (
    piAgentKind === 'prime-agent' &&
    !opts.isWsl &&
    isTuiAgentEnabled('prime-agent', disabledTuiAgents) &&
    allowLocalHook?.('prime-agent') !== false
  ) {
    const primeEnv = await piTitlebarExtensionService.buildPtyEnv(
      id,
      preexistingPrimeAgentDir,
      'prime-agent',
      { materializeDefaultHome: explicitPiAgentKind === 'prime-agent' }
    )
    Object.assign(baseEnv, primeEnv)
    exposePiManagedExtensionEnv(baseEnv, 'prime-agent', primeEnv)
  }
}

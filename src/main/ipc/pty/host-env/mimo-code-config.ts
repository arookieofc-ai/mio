import { restoreOrStripOverlayEnv } from '../../../../shared/agent-launch/startup/agent-overlay-env'
import type { PtyHookSelection } from '../../../agent-hooks/installation/agent-hook-host-settings'
import { mimoCodeHookService } from '../../../mimo/hook-service'
import { isMimoLaunchCommand, resolveMimocodeSourceConfigDir } from './pi-agent'

export async function applyMimoCodeConfig(
  id: string,
  baseEnv: Record<string, string>,
  launchCommandHint: string | undefined,
  hooksEnabled: boolean,
  allowLocalHook: PtyHookSelection['allowLocalHook']
): Promise<void> {
  // Older builds redirected MIMOCODE_HOME; a nested pane must not inherit that overlay.
  restoreOrStripOverlayEnv(baseEnv, {
    primary: 'MIMOCODE_HOME',
    overlay: 'MIO_MIMOCODE_HOME',
    source: 'MIO_MIMOCODE_SOURCE_HOME'
  })
  restoreOrStripOverlayEnv(baseEnv, {
    primary: 'MIMOCODE_CONFIG_DIR',
    overlay: 'MIO_MIMOCODE_CONFIG_DIR',
    source: 'MIO_MIMOCODE_SOURCE_CONFIG_DIR',
    preserveExplicitPrimary: true
  })
  const mimoSourceConfigDir = resolveMimocodeSourceConfigDir(baseEnv)
  if (hooksEnabled && isMimoLaunchCommand(launchCommandHint)) {
    await mimoCodeHookService.carryOverLegacyAuth({ ...process.env, ...baseEnv })
    const overlay =
      (allowLocalHook?.('mimo-code') ?? true)
        ? (await mimoCodeHookService.buildPtyEnv(id, mimoSourceConfigDir)).MIMOCODE_CONFIG_DIR
        : undefined
    if (overlay && overlay !== mimoSourceConfigDir) {
      baseEnv.MIMOCODE_CONFIG_DIR = overlay
      baseEnv.MIO_MIMOCODE_CONFIG_DIR = overlay
      if (mimoSourceConfigDir) {
        baseEnv.MIO_MIMOCODE_SOURCE_CONFIG_DIR = mimoSourceConfigDir
      }
    }
  }
}

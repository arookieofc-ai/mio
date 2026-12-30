/** C7 supplies visible demand; these production probes serve the WSL liveness supervisor. */
import {
  probeThenWatchWslMiodBridges,
  type WslMiodBridgeActivity
} from './wsl-miod-bridge-activity'
import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import {
  type MiodTerminalCensus,
  UNVERIFIABLE_MIOD_TERMINAL_CENSUS
} from '../../../shared/remote-runtime/miod-lifecycle/miod-terminal-census'
import { requestMiodTerminalCensus } from '../../managed-server/lifecycle/miod-terminal-census-client'
import { subscribeSystemPowerLifecycle } from '../../power/system-power-lifecycle'
import {
  deferUntilWslDistroRunning,
  readSettledConfirmedRunningWslDistros
} from '../discovery/wsl-background-distro-gate'
import type { WslDistroHolder } from '../discovery/wsl-distro-holder-types'
import { readWslGuestIdentity } from '../execution/wsl-guest-process-identity'
import type { WslMiodConnection } from './wsl-miod-connection-types'
import type { WslMiodConnectionManager } from './wsl-miod-connection'
import { defaultWslMiodEnvironmentId } from './wsl-miod-deploy'
import { EXIT_SETTLE_MS } from './wsl-miod-liveness-evidence'
import { requireConfirmedRunning } from './wsl-miod-connection-errors'
import { WslMiodLivenessSupervisor } from './wsl-miod-liveness-supervisor'
import { createWslMiodHostTransportAsync } from './wsl-miod-host-transport'
import { openWslMiodWatch } from './wsl-miod-watch'
import { isWslHostIdleStopped } from '../host-lifecycle/wsl-host-idle-stop'

function transportFor(distro: string, environmentId = defaultWslMiodEnvironmentId(distro)) {
  return createWslMiodHostTransportAsync({
    target: { kind: 'wsl', id: environmentId, distro, label: distro }
  })
}

/** Every session counts (activation time 0): liveness asks how many survived, not how new. */
function collectWslMiodCensus(connection: WslMiodConnection): Promise<MiodTerminalCensus> {
  const offer = parsePairingCode(connection.pairingOffer)
  return offer
    ? requestMiodTerminalCensus(pairedRuntimeConnectionFromOffer(offer), 0)
    : Promise.resolve(UNVERIFIABLE_MIOD_TERMINAL_CENSUS)
}

export function createWslMiodLivenessSupervisor(options: {
  manager: WslMiodConnectionManager
  bridgeActivity: WslMiodBridgeActivity
  holder: WslDistroHolder
  hasUserVisibleWork: (distro: string) => boolean | Promise<boolean>
}): WslMiodLivenessSupervisor {
  return new WslMiodLivenessSupervisor({
    manager: options.manager,
    readRunning: ({ distro, exitedAt, probedAfter }) => {
      const settled =
        exitedAt === null || exitedAt === undefined ? undefined : exitedAt + EXIT_SETTLE_MS
      return readSettledConfirmedRunningWslDistros(
        distro,
        probedAfter === undefined ? settled : Math.max(settled ?? -Infinity, probedAfter)
      )
    },
    readIdentity: async (distro, miodPid) =>
      readWslGuestIdentity(await transportFor(distro), miodPid),
    openWatch: (connection) =>
      probeThenWatchWslMiodBridges(
        async () =>
          openWslMiodWatch(
            await transportFor(connection.distro, connection.environmentId),
            connection.remotePort
          ),
        options.bridgeActivity,
        connection.environmentId
      ),
    collectCensus: collectWslMiodCensus,
    hasUserVisibleWork: options.hasUserVisibleWork,
    // Registered hosts use the default id; the idle-stop close lands before the exit's settle ends.
    wasIdleStopped: (distro) => isWslHostIdleStopped(defaultWslMiodEnvironmentId(distro)),
    deferUntilRunning: deferUntilWslDistroRunning,
    requireRunning: async (distro) =>
      requireConfirmedRunning(await readSettledConfirmedRunningWslDistros(distro), distro),
    // Liveness is background work: the holder may re-spawn only into a distro that runs (E9).
    ensureHolder: (distro) =>
      options.holder.ensureHeld(distro, {
        requireRunning: async () =>
          requireConfirmedRunning(await readSettledConfirmedRunningWslDistros(distro), distro)
      }),
    subscribePower: subscribeSystemPowerLifecycle
  })
}

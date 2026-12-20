import { startRepeatingTimer, type RepeatingTimerHandle } from '../../lib/repeating-timer'

/**
 * E9 for a no-boot connect: its running check passes once, then deploy and launch run many guest
 * commands. A proven stop heard meanwhile fences every later spawn, so the connect fails instead of
 * booting the distro again. A stop note that proves nothing (a holder or link ended) only makes the
 * next spawn prove the distro runs first.
 */
import {
  noteWslDistroMayHaveStopped,
  onWslDistroGateNote,
  readWslDistroRunningState
} from '../discovery/wsl-background-distro-gate'
import type { MiodHostTransport } from '../../managed-server/install/miod-host-transport'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import type { WslDistroHolder } from '../discovery/wsl-distro-holder-types'
import {
  WslDistroConfirmedStoppedError,
  WslDistroNotRunningError,
  WslDistroUnverifiableConnectError
} from './wsl-miod-connection-errors'
import type { WslMiodDeployOptions } from './wsl-miod-launch-contract'

// A previous run's holder has no exit listener here; its process-table row is polled instead.
export const ADOPTED_HOLDER_POLL_MS = 1_000

export type WslConnectStopFence = {
  /** Throws once a stop of the distro was proven since the fence opened. */
  assertNotStopped(): void
  /** `assertNotStopped`, after a running read past any unproven stop. */
  proveRunning(): Promise<void>
  /** For a synchronous spawn gate: also refuses while an unproven stop awaits `proveRunning`. */
  assertMaySpawn(): void
  /** Watches an adopted holder through the process table (no wsl.exe); its exit is an unproven stop. */
  watchAdoptedHolder(readState: () => Promise<'live' | 'exited' | 'unverifiable'>): void
  /** Runs `release` when the fence is disposed. */
  onDispose(release: () => void): void
  dispose(): void
}

export function openWslConnectStopFence(
  distro: string,
  onNote: typeof onWslDistroGateNote = onWslDistroGateNote,
  readRunningState: typeof readWslDistroRunningState = readWslDistroRunningState
): WslConnectStopFence {
  const key = wslDistroHolderKey(distro)
  let stopped = false
  let unprovenStopAt: number | null = null
  let proof: Promise<void> | null = null
  const noteUnprovenStop = (): void => {
    unprovenStopAt = performance.now()
  }
  const unsubscribe = onNote((note) => {
    if (note.kind !== 'stopped' || wslDistroHolderKey(note.distro) !== key) {
      return
    }
    if (note.seen) {
      stopped = true
    } else {
      noteUnprovenStop()
    }
  })
  const assertNotStopped = (): void => {
    if (stopped) {
      throw new WslDistroNotRunningError(distro)
    }
  }
  const assertMaySpawn = (): void => {
    assertNotStopped()
    if (unprovenStopAt !== null) {
      throw new WslDistroUnverifiableConnectError(distro)
    }
  }
  let holderExited = false
  let poll: RepeatingTimerHandle | null = null
  const releases: (() => void)[] = []
  return {
    assertNotStopped,
    proveRunning: async () => {
      assertNotStopped()
      const stopAt = unprovenStopAt
      if (stopAt !== null) {
        proof ??= (async () => {
          const state = await readRunningState(distro, {
            startedAfter: stopAt,
            retryUnverifiable: true
          })
          if (state === 'running') {
            if (unprovenStopAt === stopAt) {
              unprovenStopAt = null
            }
            return
          }
          if (state === 'stopped') {
            noteWslDistroMayHaveStopped(distro, { seen: true })
            stopped = true
            throw new WslDistroConfirmedStoppedError(distro)
          }
          throw new WslDistroUnverifiableConnectError(distro)
        })().finally(() => {
          proof = null
        })
        await proof
      }
      assertMaySpawn()
    },
    assertMaySpawn,
    watchAdoptedHolder: (readState) => {
      if (poll) {
        return
      }
      poll = startRepeatingTimer(() => {
        return readState().then(
          (state) => {
            // Unverifiable is no exit; an exit is noted once, as a holder's own exit is.
            if (state === 'exited' && !holderExited) {
              holderExited = true
              noteUnprovenStop()
            }
          },
          () => {}
        )
      }, ADOPTED_HOLDER_POLL_MS)
      poll.unref?.()
    },
    onDispose: (release) => {
      releases.push(release)
    },
    dispose: () => {
      for (const release of releases.splice(0)) {
        release()
      }
      unsubscribe()
      if (poll) {
        poll.stop()
      }
    }
  }
}

/**
 * Every command or upload through `transport` proves the fence before it starts. A WSL transport
 * also re-checks at each wsl.exe spawn: a command can wait between its entry check and that spawn.
 */
export function fenceTransportOnStop<T extends MiodHostTransport>(
  transport: T,
  fence: WslConnectStopFence
): T {
  if ('gateSpawns' in transport && typeof transport.gateSpawns === 'function') {
    fence.onDispose(transport.gateSpawns(fence.assertMaySpawn, fence.proveRunning))
  }
  const guarded =
    <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      await fence.proveRunning()
      return run.apply(transport, args)
    }
  const overrides: PropertyDescriptorMap = {
    exec: { value: guarded(transport.exec) },
    writeFile: { value: guarded(transport.writeFile) },
    uploadDirectory: { value: guarded(transport.uploadDirectory) }
  }
  const { execWithClosedStdin } = transport
  if (execWithClosedStdin) {
    overrides.execWithClosedStdin = { value: guarded(execWithClosedStdin) }
  }
  // Delegate rather than spread so prototype methods (and dispose) survive.
  return Object.create(transport, overrides)
}

/** A holder spawn re-checks the fence too: it would boot a distro stopped since the check. */
export function fenceHolderOnStop(
  holder: WslDistroHolder,
  fence: WslConnectStopFence
): WslDistroHolder {
  return {
    ...holder,
    ensureHeld: async (distro, options) => {
      const held = await holder.ensureHeld(distro, {
        requireRunning: async () => {
          if (options?.requireRunning && !(await options.requireRunning())) {
            return false
          }
          await fence.proveRunning()
          return true
        }
      })
      // A holder spawned here reports its own exit; an adopted one is only seen in the table.
      if (held.outcome === 'adopted') {
        fence.watchAdoptedHolder(() => holder.holderState(distro))
      }
      return held
    }
  }
}

/** The deploy's transport, holder and re-check; a no-boot connect (with `requireRunning`) fences them. */
export function wslConnectDeploySpawns(
  distro: string,
  transport: MiodHostTransport,
  { holder }: { holder?: WslDistroHolder },
  { requireRunning }: { requireRunning?: (distro: string) => Promise<boolean> }
): {
  options: Pick<WslMiodDeployOptions, 'holder' | 'createTransport' | 'requireRunning'>
  dispose: () => void
} {
  if (!requireRunning) {
    return { options: { holder, createTransport: () => transport }, dispose: () => {} }
  }
  const fence = openWslConnectStopFence(distro)
  return {
    options: {
      holder: holder ? fenceHolderOnStop(holder, fence) : holder,
      createTransport: () => fenceTransportOnStop(transport, fence),
      requireRunning: async () => {
        await fence.proveRunning()
        return requireRunning(distro)
      }
    },
    dispose: fence.dispose
  }
}

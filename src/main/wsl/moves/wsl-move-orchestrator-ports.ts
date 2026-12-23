import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  WSL_MOVE_CUTOVER_PHASES,
  wslMoveJournalKey
} from '../../../shared/wsl-move/wsl-move-cutover'
import { listWslMoveCutoverChain } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-cutover-journal'
import type { WslMoveDriverDeps } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-ports'
import { previewWslMove } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-preview'
import { runWslMove } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver'
import { collectWslMoveScope } from '../../persistence/moving-wsl-projects/manifest-scope/wsl-move-scope'
import type { WslMoveOrchestratorPorts } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-orchestrator-ports'
import { createWslMoveOrchestratorStore } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-orchestrator-store'
import { readWslDistroRegistrations } from '../discovery/wsl-distro-registry-id'
import { isWslDistroRunning } from '../discovery/wsl-background-distro-gate'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import { wslMappedDriveDistroForPath } from '../filesystem/wsl-mapped-drive-last-known-read'
import { runAsWslUserAct } from '../filesystem/wsl-unc-access-gate'
import { runAsWslBridgeMove } from '../host-lifecycle/wsl-bridge-offline'
import type { WslHostService } from '../host-lifecycle/wsl-host-service'
import { defaultWslMiodEnvironmentId } from '../miod/wsl-miod-environment-id'
import type { WslMoveDesktopEvents } from './wsl-move-desktop-events'

export function hasBridgeProjects(deps: WslMoveDriverDeps, distro: string): boolean {
  const rows = deps.readCatalog()
  const scope = collectWslMoveScope(rows, distro)
  if (scope.repoIds.length || scope.folderWorkspaceIds.length) {
    return true
  }
  const belongs = (path: string) => {
    const mapped = wslMappedDriveDistroForPath(path)
    return mapped !== null && wslDistroHolderKey(mapped) === wslDistroHolderKey(distro)
  }
  return (
    rows.repos.some((repo) => belongs(repo.path)) ||
    rows.folderWorkspaces.some((folder) => belongs(folder.folderPath))
  )
}

export function wslMoveOrchestratorPorts(args: {
  hosts: WslHostService
  driver: WslMoveDriverDeps
  userDriver: WslMoveDriverDeps
  acceptsMoves: () => boolean
  events: WslMoveDesktopEvents
  automatic: () => boolean
  enabled: () => boolean
  release: WslMoveOrchestratorPorts['releaseFinishedMove']
}): WslMoveOrchestratorPorts {
  const { hosts, driver, events, automatic, enabled } = args
  const canRunAutomatically = async (distro: string) =>
    automatic() &&
    isHostReady(distro) &&
    (await isWslDistroRunning(distro, { startedAfter: Date.now() })) &&
    automatic() &&
    isHostReady(distro)
  const record = (distro: string) => hosts.recordForEnvironment(defaultWslMiodEnvironmentId(distro))
  const isHostReady = (distro: string) =>
    hosts
      .getStatuses()
      .some(
        (status) =>
          status.environmentId === defaultWslMiodEnvironmentId(distro) &&
          status.state === 'ready' &&
          !status.removalPending
      )
  const latest = (distro: string) =>
    listWslMoveCutoverChain(driver.userDataPath, wslMoveJournalKey(distro)).findLast(
      (move) =>
        WSL_MOVE_CUTOVER_PHASES.indexOf(move.phase) >=
        WSL_MOVE_CUTOVER_PHASES.indexOf('destination-committed')
    )
  return {
    ...createWslMoveOrchestratorStore(driver.userDataPath),
    now: Date.now,
    appVersion: getAppEnvironment().getVersion(),
    autoMoveEnabled: enabled,
    autoMovesBridgeProjects: automatic,
    isHostReady,
    listKnownDistros: async () =>
      (await readWslDistroRegistrations())?.map((row) => row.distro) ?? null,
    hasHost: async (distro) => (await record(distro)) !== null,
    hostRemovalPending: async (distro) => !!(await record(distro))?.pendingStop,
    isDistroInUse: async (distro, check) => {
      if ((await record(distro)) || latest(distro) || hasBridgeProjects(driver, distro)) {
        return true
      }
      return !!check?.droppingLostHold && (await driver.isDistroRegistered(distro)) !== false
    },
    prepareHost: async (distro, stillWanted) => {
      if (!automatic() || !stillWanted() || !events.hasSingleWindow()) {
        return 'failed'
      }
      const candidates = (await hosts.listDistros()).filter(
        (row) => wslDistroHolderKey(row.name) === wslDistroHolderKey(distro)
      )
      const [row] = candidates
      if (candidates.length !== 1 || !row || row.state === 'unverifiable' || row.version !== 2) {
        return 'unverifiable'
      }
      if (row.state !== 'running') {
        return 'not-running'
      }
      const saved = await record(distro)
      if (!automatic() || !stillWanted() || saved?.pendingStop || !events.hasSingleWindow()) {
        return 'failed'
      }
      if (saved) {
        await hosts.ensureForRuntimeCall(saved.environmentId)
      } else {
        if (row.environmentId || !hasBridgeProjects(driver, distro)) {
          return 'failed'
        }
        const result = await hosts.add({ distro: row.name, startIfStopped: false })
        if (!result.ok) {
          return 'failed'
        }
      }
      return isHostReady(distro) ? 'ready' : 'failed'
    },
    preview: async (distro, userAsked) => {
      const sleptPanes = await events.requestSleptPanes()
      if (userAsked ? !args.acceptsMoves() : !(await canRunAutomatically(distro))) {
        return { outcome: 'refused', code: 'wsl_move_unavailable' }
      }
      return runAsWslBridgeMove(distro, () =>
        previewWslMove(
          userAsked ? args.userDriver : driver,
          { distro, sleptPanes },
          { settleInterrupted: userAsked ? 'finish-now' : 'finish-at-restart' }
        )
      )
    },
    start: async (distro, stillWanted, fromPreview, userAsked) => {
      const sleptPanes = await events.requestSleptPanes()
      const allowed = userAsked ? args.acceptsMoves() : await canRunAutomatically(distro)
      if (!stillWanted() || !allowed) {
        return { outcome: 'refused', code: 'wsl_move_cancelled' }
      }
      return runAsWslBridgeMove(distro, () =>
        runWslMove(userAsked ? args.userDriver : driver, {
          distro,
          sleptPanes,
          ...fromPreview
        })
      )
    },
    finishedMove: (distro) => {
      const move = latest(distro)
      return move
        ? { migrationId: move.migrationId, distroGuid: move.manifest.source.distroGuid }
        : null
    },
    checkMovedDistro: async (distro, move) => {
      const registered = await driver.isDistroRegistered(distro, move.distroGuid)
      if (registered === false) {
        return 'gone'
      }
      if (registered === null || !isHostReady(distro)) {
        return 'unknown'
      }
      const host = await driver.connectHost(distro)
      if (!host || (move.distroGuid && move.distroGuid !== host.distroGuid)) {
        return 'unknown'
      }
      const holding = await host.readHolding()
      const cutover = latest(distro)
      if (!cutover || cutover.migrationId !== move.migrationId) {
        return 'unknown'
      }
      const { scopeRepoIds, scopeFolderWorkspaceIds } = cutover.manifest.source
      return scopeRepoIds.some((id) => holding.repoIds.includes(id)) ||
        scopeFolderWorkspaceIds.some((id) => holding.folderWorkspaceIds.includes(id))
        ? 'present'
        : 'replaced'
    },
    releaseFinishedMove: args.release,
    publish: (records) => events.publish({ type: 'orchestrator', records }),
    schedule: (delay, run) => {
      const timer = setTimeout(run, delay)
      timer.unref()
      return () => clearTimeout(timer)
    },
    track: () => {},
    runAsUserAct: runAsWslUserAct
  }
}

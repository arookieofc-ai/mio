/**
 * The move driver's production ports on this desktop: every read goes to the store that owns the
 * fact (the daemon for live sessions, the hook server for agent state, the process table for
 * foreground work, the profile store for the catalog), and every unverifiable answer blocks the
 * move rather than being slept around.
 */
import { randomUUID } from 'node:crypto'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { WslMoveFocusBeforePause } from '../../../shared/wsl-move/wsl-move-cutover'
import { daemonHistoryPath } from '../../daemon/launch/daemon-launch-paths'
import { HistoryReader } from '../../daemon/history/restoration/history-reader'
import {
  countInProcessFallbackTerminals,
  listLiveDaemonSessions
} from '../../daemon/providers/lifecycle/daemon-provider-state'
import { ptyPaneKey } from '../../ipc/pty/pane/key-state'
import { tryGetProviderForPty } from '../../ipc/pty/provider/registry'
import { inspectPtyProviderProcessForRenderer } from '../../providers/pty/process-inspection'
import type { Store } from '../../persistence/loading-store/store'
import { exportWslMoveManifest } from '../../persistence/moving-wsl-projects/manifest-scope/wsl-move-manifest-export'
import type { WslMoveDriverDeps } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-ports'
import { proveWslMoveTerminalsExited } from '../../persistence/moving-wsl-projects/quiescence/wsl-move-exit-proof'
import {
  isWslMoveProjectFenced,
  wslMoveProjectRefForWorkspace
} from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import {
  captureWslMoveRestoreHints,
  type WslMoveRestoreHintPane
} from '../../persistence/moving-wsl-projects/terminal-state/wsl-move-restore-hints'
import {
  listWslMoveSleptSessionPanes,
  readWslMoveSleptScrollbackFromHistory,
  withSleptSessionPanes,
  wslMoveSleptSpoolRoot,
  wslMoveTabTitle
} from '../../persistence/moving-wsl-projects/terminal-state/wsl-move-slept-scrollback'
import { buildWslMoveShellHistoryBlobs } from '../../persistence/moving-wsl-projects/terminal-state/wsl-move-shell-history-blobs'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { makeTerminalScrollbackSnapshotRef } from '../../pty/scrollback/terminal-scrollback-snapshots'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { isWslDistroRegistered } from '../discovery/wsl-distro-registry-id'
import {
  classifyWslMappedDrive,
  readWslMappedDriveShareNow
} from '../filesystem/wsl-mapped-drive-share'
import { readWslGuestPaneProcesses } from '../execution/wsl-guest-pane-processes'
import type { WslMoveDesktopEvents } from './wsl-move-desktop-events'
import { connectWslMoveHost } from './wsl-move-host'
import {
  collectWslMoveGateInputs,
  listWslMovePanes,
  type WslMoveGateFactSources
} from './wsl-move-driver-gate-facts'
import {
  classifyWslMoveGuestPaneForeground,
  wslMoveGuestPaneShellCwd
} from './wsl-move-driver-guest-foreground'
import { pauseWorkspacesForProjectMove } from './wsl-move-driver-pause'
import { windowsGitWorktreeVerdict } from './wsl-move-driver-windows-git'

/** The guest process read's budget; a distro that cannot answer leaves the gate unverifiable. */
const GUEST_PROCESS_TIMEOUT_MS = 10_000

/** Each live bridge pane's shell folder, one process read per distro. */
async function readWslMovePaneShellCwds(
  panes: readonly WslMoveRestoreHintPane[]
): Promise<Map<string, string>> {
  const cwds = new Map<string, string>()
  const distros = new Set(panes.flatMap((pane) => (pane.wslDistro ? [pane.wslDistro] : [])))
  for (const distro of distros) {
    const rows = await readWslGuestPaneProcesses(distro, GUEST_PROCESS_TIMEOUT_MS)
    for (const pane of panes) {
      const cwd =
        rows && pane.wslDistro === distro ? wslMoveGuestPaneShellCwd(rows, pane.paneKey) : null
      if (cwd) {
        cwds.set(pane.paneKey, cwd)
      }
    }
  }
  return cwds
}

export function wslMoveDriverDeps(args: {
  runtime: MioRuntimeService
  store: Store
  userDataPath: string
  mode: 'user' | 'automatic'
  events: WslMoveDesktopEvents
  mayPause: () => boolean
  progress: WslMoveDriverDeps['progress']
  finishOnDesktop: WslMoveDriverDeps['finishOnDesktop']
}): WslMoveDriverDeps {
  const { runtime, store, userDataPath, mode, progress, finishOnDesktop } = args
  const facts: WslMoveGateFactSources = {
    listTerminals: (workspaceIds) => runtime.listWslMoveLiveTerminals(workspaceIds),
    paneKeyForPty: (ptyId) => ptyPaneKey.get(ptyId) ?? runtime.wslMovePaneKeyForPty(ptyId),
    inspect: async (ptyId) => {
      const provider = tryGetProviderForPty(ptyId)
      if (!provider) {
        throw new Error('terminal_gone')
      }
      // After a relaunch, a pane the window has not reopened is still live in the daemon.
      return inspectPtyProviderProcessForRenderer(provider, ptyId, {
        scanChildProcesses: true,
        includeUnattached: true
      })
    },
    agentRows: (paneKey) => agentHookServer.getStatusRowsForPaneOrHandle(paneKey),
    scrollbackBytes: async (tabId, leafId) =>
      (await store.statTerminalScrollbackSnapshotSize(
        makeTerminalScrollbackSnapshotRef(tabId, leafId)
      )) ?? 0,
    automationRuns: () => store.listAutomationRuns(),
    dispatches: () =>
      (runtime.getExistingOrchestrationDb()?.listLegacyWorkerTerminalRecoveryRows() ?? []).map(
        (row) => ({
          dispatchId: row.dispatch_id,
          worktreeId: row.worktree_id,
          state: row.worker_state
        })
      ),
    ...(process.platform === 'win32'
      ? {
          guestForegrounds: async (distro: string, paneKeys: readonly string[]) => {
            const rows = await readWslGuestPaneProcesses(distro, GUEST_PROCESS_TIMEOUT_MS)
            if (!rows) {
              console.warn('[wsl-move] Could not list processes in', distro)
              return new Map()
            }
            return new Map(
              paneKeys.map((key) => [key, classifyWslMoveGuestPaneForeground(rows, key)])
            )
          }
        }
      : {})
  }
  return {
    userDataPath,
    readCatalog: () => ({
      repos: store.getRepos(),
      folderWorkspaces: store.getFolderWorkspaces(),
      projectGroups: store.getProjectGroups()
    }),
    connectHost: (distro) => connectWslMoveHost(userDataPath, distro, mode),
    isDistroRegistered: (distro, distroGuid) => isWslDistroRegistered(distro, distroGuid),
    exportManifest: (request) => exportWslMoveManifest(store, request),
    ...(process.platform === 'win32'
      ? {
          driveShares: {
            classify: (letter: string) => classifyWslMappedDrive(letter),
            readNow: (letter: string) => readWslMappedDriveShareNow(letter)
          },
          windowsGitVerdict: windowsGitWorktreeVerdict
        }
      : {}),
    gateInputs: (scope) => collectWslMoveGateInputs(facts, scope),
    listPanes: (scope) => listWslMovePanes(facts, scope),
    sessionFocus: (): WslMoveFocusBeforePause => {
      const session = store.getWorkspaceSession(LOCAL_EXECUTION_HOST_ID)
      return {
        activeWorktreeId: session.activeWorktreeId,
        activeWorkspaceKey: session.activeWorkspaceKey ?? null,
        activeWorkspaceExecutionHostId: session.activeWorkspaceExecutionHostId ?? null
      }
    },
    sleptSessionPanes: (workspaceIds, reported) =>
      listWslMoveSleptSessionPanes(store.getWorkspaceSession(), workspaceIds, reported),
    ...(process.platform === 'win32' ? { shellCwds: readWslMovePaneShellCwds } : {}),
    quiesce: {
      sleepWorkspaces: async (workspaceIds, pausedIds) => {
        const slept = await pauseWorkspacesForProjectMove(
          runtime,
          args.events,
          workspaceIds,
          pausedIds,
          {
            store,
            refreshTerminals: () => runtime.refreshWslMoveLiveTerminalsAfterSleep(),
            hasLiveTerminal: (worktreeId) =>
              runtime.listWslMoveLiveTerminals([worktreeId]).length > 0,
            // A move's own exit proof still covers a skipped folder, so a missing one may pass.
            exitCheckFollows: true,
            stopChats: (worktreeId) => runtime.stopLocalWorkspaceChats(worktreeId)
          }
        )
        if (slept.failedWorktreeIds.length > 0) {
          console.warn('[wsl-move] Sleep left workspaces awake:', slept.failedWorktreeIds)
        }
        return slept
      },
      livePtyIds: (workspaceIds) =>
        runtime.listWslMoveLiveTerminals(workspaceIds).map((terminal) => terminal.ptyId),
      captureRestoreHints: (panes, distro, mappedDrives) =>
        captureWslMoveRestoreHints(
          new HistoryReader(daemonHistoryPath()),
          panes,
          distro,
          mappedDrives
        ),
      proveExited: async (scope) => {
        const fallback = await countInProcessFallbackTerminals()
        return proveWslMoveTerminalsExited(
          {
            listSessions: listLiveDaemonSessions,
            countFallbackSessions: () => fallback,
            isScopeFenced: () =>
              [...scope.workspaceKeys].every((key) =>
                isWslMoveProjectFenced(store, wslMoveProjectRefForWorkspace(key))
              )
          },
          scope
        )
      }
    },
    snapshots: store,
    sleptScrollback: (panes, distro, migrationId, workspaceIds, reported, mappedDrives) =>
      readWslMoveSleptScrollbackFromHistory(
        new HistoryReader(daemonHistoryPath()),
        withSleptSessionPanes(
          panes,
          listWslMoveSleptSessionPanes(store.getWorkspaceSession(), workspaceIds, reported)
        ),
        distro,
        wslMoveSleptSpoolRoot(userDataPath, migrationId),
        (tabId) => wslMoveTabTitle(store.getWorkspaceSession(), tabId),
        () => new Date(),
        mappedDrives
      ),
    shellHistory: (distro, worktrees) => buildWslMoveShellHistoryBlobs({ distro, worktrees }),
    finishOnDesktop,
    progress,
    newMigrationId: () => randomUUID(),
    now: () => new Date(),
    initiator: mode === 'user' ? 'user' : 'auto',
    mayPause: args.mayPause
  }
}

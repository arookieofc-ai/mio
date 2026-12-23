import { z } from 'zod'
import type { WslMoveApi } from '../../../shared/desktop-api/api/wsl/wsl-move-api'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  isWslMoveCutoverFinished,
  wslMoveJournalKey,
  type WslMoveCutover
} from '../../../shared/wsl-move/wsl-move-cutover'
import type { WslMoveUseLocallyResult } from '../../../shared/wsl-move/wsl-moved-project'
import type { Store } from '../../persistence/loading-store/store'
import {
  listWslMoveCutoverChain,
  removeCommittedWslMoveCutover,
  scanWslMoveCutovers
} from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-cutover-journal'
import { runWslMoveHostAutomationsExclusive } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-host-automations-lock'
import { runWslMoveRetentionPass } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-retention'
import { wslMoveDesktopRewriteContext } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-desktop-rewrite'
import { applyWslMoveSessionFocus } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-main-rewrite-stores'
import {
  wslMoveRewriteScope,
  type WslMoveRewriteScope
} from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-rewrite-scope'
import { wslMoveReleasedSessionFocusPatch } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-session-seed'
import type { WslMoveOrchestratorPorts } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-orchestrator-ports'
import { claimWslMoveUndo } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-running-moves'
import { isWslDistroRegistered } from '../discovery/wsl-distro-registry-id'
import type { HostRequest } from './wsl-move-destination'
import { connectWslMoveHost } from './wsl-move-host'
import {
  prepareWslMoveAutomationRelease,
  wslMoveHostRunsStopped
} from './wsl-move-release-automations'

const terminalList = lazyZodSchema(() =>
  z.object({
    terminals: z.array(z.object({ worktreeId: z.string().min(1) })),
    totalCount: z.number().int().nonnegative(),
    truncated: z.boolean()
  })
)

async function hostTerminalsStopped(request: HostRequest, scope: WslMoveRewriteScope) {
  const { terminals, totalCount, truncated } = terminalList.parse(
    await request('terminal.list', {
      requireFreshPtyLiveness: true,
      includePreview: false,
      includeVisualLayouts: false,
      limit: 10000
    })
  )
  return (
    !truncated &&
    totalCount === terminals.length &&
    terminals.every((row) => !scope.inScope(row.worktreeId))
  )
}

function projectIds(move: Readonly<WslMoveCutover>) {
  const { scopeRepoIds, scopeFolderWorkspaceIds } = move.manifest.source
  return { repoIds: [...scopeRepoIds], folderWorkspaceIds: [...scopeFolderWorkspaceIds] }
}

function retainedHere(store: Store, move: Readonly<WslMoveCutover>) {
  const { repoIds, folderWorkspaceIds } = projectIds(move)
  const { migrationId, destinationEnvironmentId } = move
  const repos = new Set(
    store
      .getRepos()
      .filter(
        (row) =>
          row.miodRetained?.migrationId === migrationId &&
          row.miodRetained.environmentId === destinationEnvironmentId
      )
      .map((row) => row.id)
  )
  const folders = new Set(
    store
      .getFolderWorkspaces()
      .filter(
        (row) =>
          row.miodRetained?.migrationId === migrationId &&
          row.miodRetained.environmentId === destinationEnvironmentId
      )
      .map((row) => row.id)
  )
  return repoIds.every((id) => repos.has(id)) && folderWorkspaceIds.every((id) => folders.has(id))
}

async function releaseHost(
  userDataPath: string,
  move: Readonly<WslMoveCutover>
): Promise<HostRequest | null> {
  const { distro, distroGuid } = move.manifest.source
  const registered = await isWslDistroRegistered(distro, distroGuid)
  if (registered === false) {
    return null
  }
  if (!registered || !distroGuid) {
    throw new Error('wsl_move_distro_identity_unverified')
  }
  const host = await connectWslMoveHost(userDataPath, distro, 'automatic')
  if (
    !host ||
    host.distroGuid !== distroGuid ||
    host.environmentId !== move.destinationEnvironmentId
  ) {
    throw new Error('wsl_move_host_identity_unverified')
  }
  const holding = await host.readHolding()
  const { repoIds, folderWorkspaceIds } = projectIds(move)
  if (
    !repoIds.every((id) => holding.repoIds.includes(id)) ||
    !folderWorkspaceIds.every((id) => holding.folderWorkspaceIds.includes(id))
  ) {
    throw new Error('wsl_move_host_holding_changed')
  }
  return host.request
}

export function createWslMoveRelease({
  store,
  userDataPath,
  ready
}: {
  store: Store
  userDataPath: string
  ready: () => boolean
}): {
  useProjectHereAgain: WslMoveApi['useProjectHereAgain']
  releaseFinishedMove: WslMoveOrchestratorPorts['releaseFinishedMove']
} {
  const head = (distro: string) =>
    listWslMoveCutoverChain(userDataPath, wslMoveJournalKey(distro)).at(-1)

  async function release(
    move: Readonly<WslMoveCutover>,
    unsaved: readonly string[]
  ): Promise<WslMoveUseLocallyResult> {
    const { distro } = move.manifest.source
    const latest = head(distro)
    if (!latest) {
      return { released: false, reason: 'not-moved' }
    }
    if (latest.migrationId !== move.migrationId) {
      return { released: false, reason: 'superseded', newerMove: projectIds(latest) }
    }
    if (!isWslMoveCutoverFinished(latest)) {
      return { released: false, reason: 'move-running' }
    }
    const scope = wslMoveRewriteScope(wslMoveDesktopRewriteContext(userDataPath, latest))
    const unsavedWorkspaceIds = unsaved.filter(scope.inScope)
    if (unsavedWorkspaceIds.length) {
      return { released: false, reason: 'unsaved-files', unsavedWorkspaceIds }
    }
    if (!retainedHere(store, latest)) {
      return { released: false, reason: 'failed', detail: 'wsl_move_source_not_retained' }
    }
    const request = await releaseHost(userDataPath, latest)
    const ids = (latest.manifest.payload.dormantState?.automations ?? []).map((row) => row.id)
    const stopped = await prepareWslMoveAutomationRelease(store, userDataPath, latest, ids, request)
    if (stopped.outcome !== 'stopped') {
      return {
        released: false,
        reason: stopped.outcome === 'failed' ? 'failed' : 'host-unreachable'
      }
    }
    let revert: (() => Promise<void>) | undefined
    let committed = false
    try {
      if (
        request &&
        (!(await wslMoveHostRunsStopped(request, ids)) ||
          !(await hostTerminalsStopped(request, scope)))
      ) {
        return { released: false, reason: 'host-still-running' }
      }
      revert = await stopped.applyHere()
      if (
        !ready() ||
        head(distro)?.migrationId !== latest.migrationId ||
        !retainedHere(store, latest)
      ) {
        return { released: false, reason: 'failed' }
      }
      removeCommittedWslMoveCutover(userDataPath, latest.migrationId)
      committed = true
    } finally {
      if (!committed) {
        await revert?.()
        await stopped.restore()
      }
    }
    try {
      applyWslMoveSessionFocus(store, scope, wslMoveReleasedSessionFocusPatch)
      await runWslMoveRetentionPass({ store, userDataPath })
    } catch (error) {
      console.warn('[wsl-move] Released project needs desktop reconciliation', error)
    }
    return { released: true, distro, ...projectIds(latest) }
  }

  async function undo(
    find: () => Readonly<WslMoveCutover> | undefined,
    unsaved: readonly string[]
  ): Promise<WslMoveUseLocallyResult> {
    if (!ready()) {
      return { released: false, reason: 'gated-off' }
    }
    try {
      const move = find()
      if (!move) {
        return { released: false, reason: 'not-moved' }
      }
      const unlock = claimWslMoveUndo(move.manifest.source.distro)
      if (!unlock) {
        return { released: false, reason: 'move-running' }
      }
      try {
        return await runWslMoveHostAutomationsExclusive(() => release(move, unsaved))
      } finally {
        unlock()
      }
    } catch (error) {
      console.warn('[wsl-move] Refused release', error)
      return { released: false, reason: 'host-unreachable' }
    }
  }
  return {
    useProjectHereAgain: ({ kind, id, unsavedWorkspaceIds }) =>
      undo(
        () =>
          scanWslMoveCutovers(userDataPath).find(({ manifest: { source } }) =>
            (kind === 'repo' ? source.scopeRepoIds : source.scopeFolderWorkspaceIds).includes(id)
          ),
        unsavedWorkspaceIds ?? []
      ),
    releaseFinishedMove: (distro, unsaved) => undo(() => head(distro), unsaved)
  }
}

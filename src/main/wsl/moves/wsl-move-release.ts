import type { WslMoveApi } from '../../../shared/desktop-api/api/wsl/wsl-move-api'
import { errorMessage } from '../../../shared/errors/error-message'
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
import { wslMoveRewriteScope } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-rewrite-scope'
import { wslMoveReleasedSessionFocusPatch } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-session-seed'
import type { WslMoveOrchestratorPorts } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-orchestrator-ports'
import { claimWslMoveUndo } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-running-moves'
import { prepareWslMoveAutomationRelease } from './wsl-move-release-automations'
import {
  defaultHostPorts,
  releaseHost,
  WslMoveHostUnavailableError,
  wslMoveHostActivityStopped,
  type WslMoveReleaseHostPorts
} from './wsl-move-release-host'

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

export function createWslMoveRelease({
  store,
  userDataPath,
  ready,
  host: hostPorts
}: {
  store: Store
  userDataPath: string
  ready: () => boolean
  host?: Partial<WslMoveReleaseHostPorts>
}): {
  useProjectHereAgain: WslMoveApi['useProjectHereAgain']
  releaseFinishedMove: WslMoveOrchestratorPorts['releaseFinishedMove']
} {
  const ports = { ...defaultHostPorts, ...hostPorts }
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
    const bindingHolds = () => {
      const current = head(distro)
      return (
        ready() &&
        current?.migrationId === latest.migrationId &&
        current.manifestSha256 === latest.manifestSha256 &&
        retainedHere(store, latest)
      )
    }
    const request = await releaseHost(userDataPath, latest, ports)
    const ids = [
      ...new Set((latest.manifest.payload.dormantState?.automations ?? []).map((row) => row.id))
    ]
    const stopped = await prepareWslMoveAutomationRelease(store, userDataPath, latest, ids, request)
    if (stopped.outcome !== 'stopped') {
      if (stopped.outcome === 'failed') {
        return { released: false, reason: 'failed', detail: 'host-automations' }
      }
      if (stopped.outcome === 'removal-pending') {
        return { released: false, reason: 'failed', detail: 'host-removal-pending' }
      }
      return { released: false, reason: 'host-unreachable', detail: 'host-automations' }
    }
    const hostActivityStopped = () => wslMoveHostActivityStopped(request, ids, scope)

    const rollback = async (revert: (() => Promise<void>) | undefined) => {
      const errors: unknown[] = []
      try {
        await revert?.()
      } catch (error) {
        errors.push(error)
      }
      try {
        await stopped.restore()
      } catch (error) {
        errors.push(error)
      }
      if (errors.length > 0) {
        throw errors[0]
      }
    }
    let revert: (() => Promise<void>) | undefined
    let committed = false
    try {
      if (!bindingHolds()) {
        return { released: false, reason: 'failed', detail: 'wsl_move_release_binding_changed' }
      }
      if (!(await hostActivityStopped())) {
        return { released: false, reason: 'host-still-running' }
      }
      revert = await stopped.applyHere()
      if (!bindingHolds()) {
        return {
          released: false,
          reason: 'failed',
          detail: 'wsl_move_release_binding_changed'
        }
      }
      if (!(await hostActivityStopped())) {
        return { released: false, reason: 'host-still-running' }
      }
      if (!bindingHolds()) {
        return {
          released: false,
          reason: 'failed',
          detail: 'wsl_move_release_binding_changed'
        }
      }
      removeCommittedWslMoveCutover(userDataPath, latest.migrationId)
      committed = true
    } finally {
      if (!committed) {
        await rollback(revert)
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
      if (error instanceof WslMoveHostUnavailableError) {
        return { released: false, reason: 'host-unreachable', detail: error.detail }
      }
      const detail = errorMessage(error) || 'wsl_move_release_failed'
      return { released: false, reason: 'failed', detail }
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

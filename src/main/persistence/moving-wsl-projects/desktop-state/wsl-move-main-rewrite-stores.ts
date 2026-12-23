import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type {
  WslMoveCutover,
  WslMoveFocusBeforePause
} from '../../../../shared/wsl-move/wsl-move-cutover'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../../../../shared/workspace-session/workspace-session-state-types'
import type { Store } from '../../loading-store/store'
import { wslMoveAutomationHostFilterUpdate } from './wsl-move-automation-filter-rewrite'
import { registerWslMoveDesktopRewriteStore } from './wsl-move-desktop-rewrite-stores'
import { wslMoveRewriteScope, type WslMoveRewriteScope } from './wsl-move-rewrite-scope'
import { withWslMoveSeededViewState } from './wsl-move-seeded-view-state'
import { wslMoveHostSessionSeed, wslMoveSessionGlobalsPatch } from './wsl-move-session-seed'
import { rewriteWslMoveUiRouting } from './wsl-move-ui-routing-rewrite'

export type WslMoveMainRewriteProfile = Pick<
  Store,
  | 'getUI'
  | 'updateUI'
  | 'getWorkspaceSession'
  | 'patchWorkspaceSession'
  | 'setWorkspaceSession'
  | 'flushPendingOrThrowAsync'
>

export function registerWslMoveMainRewriteStores(
  profile: WslMoveMainRewriteProfile,
  onUiRewrite: (keys: string[]) => void
): void {
  // Resolves once this pass's writes are on disk, not merely scheduled.
  const flush = (): Promise<void> => profile.flushPendingOrThrowAsync()
  registerWslMoveDesktopRewriteStore({
    id: 'ui-routing',
    side: 'main',
    run: (context) => {
      const ui = profile.getUI()
      const automationHostFilter = wslMoveAutomationHostFilterUpdate(
        ui.automationHostFilter,
        context.cutover.manifest.payload.dormantState?.automations?.length ?? 0
      )
      const updates = {
        ...rewriteWslMoveUiRouting(ui, wslMoveRewriteScope(context)),
        ...(automationHostFilter ? { automationHostFilter } : {})
      }
      const keys = Object.keys(updates)
      if (keys.length > 0) {
        profile.updateUI(updates)
        onUiRewrite(keys)
      }
    },
    flush
  })
  registerWslMoveDesktopRewriteStore({
    id: 'session-globals',
    side: 'main',
    run: (context) => {
      applyWslMoveSessionFocus(
        profile,
        wslMoveRewriteScope(context),
        wslMoveSessionGlobalsPatch,
        context.cutover.focusBeforePause
      )
    },
    flush
  })
  registerWslMoveDesktopRewriteStore({
    id: 'host-session-seed',
    side: 'main',
    run: (context) => {
      const seeded = applyWslMoveHostSessionSeed(
        profile,
        context.cutover,
        wslMoveRewriteScope(context),
        new Set(context.cutover.seededHostWorkspaceIds)
      )
      if (seeded.length > 0) {
        // Recorded before the flush: a crash may then lose the seed, but never revives a closed tab.
        context.recordSeededHostWorkspaceIds(seeded)
      }
    },
    flush
  })
}

export function applyWslMoveSessionFocus(
  profile: Pick<Store, 'getWorkspaceSession' | 'patchWorkspaceSession'>,
  scope: WslMoveRewriteScope,
  focusPatch: (
    session: WorkspaceSessionState,
    scope: WslMoveRewriteScope
  ) => WorkspaceSessionPatch | null = wslMoveSessionGlobalsPatch,
  focusBeforePause?: WslMoveFocusBeforePause
): boolean {
  const session = profile.getWorkspaceSession(LOCAL_EXECUTION_HOST_ID)
  // Sleeping the active workspace clears focus. A later user selection takes precedence.
  const cleared = !session.activeWorktreeId && !session.activeWorkspaceKey
  const patch = focusPatch(
    cleared && focusBeforePause ? { ...session, ...focusBeforePause } : session,
    scope
  )
  if (!patch) {
    return false
  }
  // A move's (or its undo's) one-shot rewrite of focus; no LayoutCommand owns focus.
  profile.patchWorkspaceSession(patch, LOCAL_EXECUTION_HOST_ID)
  return true
}

export function applyWslMoveHostSessionSeed(
  profile: Pick<Store, 'getWorkspaceSession' | 'setWorkspaceSession'>,
  cutover: Pick<WslMoveCutover, 'manifest' | 'destinationEnvironmentId'>,
  scope: WslMoveRewriteScope,
  alreadySeeded: ReadonlySet<string>
): string[] {
  const carried = cutover.manifest.payload.dormantState?.workspaceSession
  if (!carried) {
    return []
  }
  const hostId = scope.destinationHostId
  const existing = profile.getWorkspaceSession(hostId)
  const seed = wslMoveHostSessionSeed(carried, existing, scope, alreadySeeded)
  if (!seed) {
    return []
  }
  const seededIds = new Set(seed.workspaceIds)
  const next =
    withWslMoveSeededViewState(
      seed.session,
      profile.getWorkspaceSession(LOCAL_EXECUTION_HOST_ID),
      { ...scope, destinationEnvironmentId: cutover.destinationEnvironmentId },
      seededIds
    ) ?? seed.session
  // A move's one-shot seed; layout commands refuse runtime hosts.
  profile.setWorkspaceSession(next, hostId)
  return [...seededIds]
}

import type { Store } from '../../loading-store/store'
import { wslMoveAutomationHostFilterUpdate } from './wsl-move-automation-filter-rewrite'
import { registerWslMoveDesktopRewriteStore } from './wsl-move-desktop-rewrite-stores'
import { wslMoveRewriteScope } from './wsl-move-rewrite-scope'
import { rewriteWslMoveUiRouting } from './wsl-move-ui-routing-rewrite'

export type WslMoveMainRewriteProfile = Pick<
  Store,
  'getUI' | 'updateUI' | 'applyWslMoveSessionRewrite' | 'flushPendingOrThrowAsync'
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
    run: async (context) => {
      await profile.applyWslMoveSessionRewrite({
        kind: 'focus',
        scope: wslMoveRewriteScope(context),
        focusBeforePause: context.cutover.focusBeforePause
      })
    },
    flush
  })
  registerWslMoveDesktopRewriteStore({
    id: 'host-session-seed',
    side: 'main',
    run: async (context) => {
      const seeded = await profile.applyWslMoveSessionRewrite({
        kind: 'seed',
        scope: wslMoveRewriteScope(context),
        cutover: context.cutover
      })
      if (seeded.length > 0) {
        // Recorded before the flush: a crash may then lose the seed, but never revives a closed tab.
        context.recordSeededHostWorkspaceIds(seeded)
      }
    },
    flush
  })
}

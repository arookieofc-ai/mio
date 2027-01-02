import type { MioRuntimeWithTransitionGraphReloadToTerminalState as TransitionGraphReloadToTerminalStateMethods } from './session-graph-authority'
import type { MioRuntimeWithBindPtyIncarnationHandle as BindPtyIncarnationHandleMethods } from '../terminal/identity/terminal-handle-bindings'
import { MioRuntimeWithSessionTitleAuthority } from '../session-tabs/publication/session-title-publisher'
import type { RuntimeRendererReloadFence } from './renderer-reload-fence'
import { HEADLESS_RUNTIME_WINDOW_ID } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { rendererStatusReplica } from './renderer-status-replica'

export abstract class RuntimeSessionGraphReload extends MioRuntimeWithSessionTitleAuthority {
  /** Phone frames held for an unseeded renderer's snapshot are owed once it loses authority. */
  protected releaseUnseededPhoneFrames(): void {
    for (const worktreeId of rendererStatusReplica(this).unseededWorktrees()) {
      this.scheduleMobileSessionTabsChanged(worktreeId)
    }
  }

  protected abstract clearPtyIncarnationHandles(
    ...args: Parameters<BindPtyIncarnationHandleMethods['clearPtyIncarnationHandles']>
  ): ReturnType<BindPtyIncarnationHandleMethods['clearPtyIncarnationHandles']>

  protected abstract invalidatePtyIncarnationHandle(
    ...args: Parameters<BindPtyIncarnationHandleMethods['invalidatePtyIncarnationHandle']>
  ): ReturnType<BindPtyIncarnationHandleMethods['invalidatePtyIncarnationHandle']>

  protected abstract refreshWritableFlags(
    ...args: Parameters<BindPtyIncarnationHandleMethods['refreshWritableFlags']>
  ): ReturnType<BindPtyIncarnationHandleMethods['refreshWritableFlags']>

  protected abstract rememberDetachedPreAllocatedLeaves(
    ...args: Parameters<BindPtyIncarnationHandleMethods['rememberDetachedPreAllocatedLeaves']>
  ): ReturnType<BindPtyIncarnationHandleMethods['rememberDetachedPreAllocatedLeaves']>

  protected abstract shouldRestoreHeadlessGraph(
    ...args: Parameters<TransitionGraphReloadToTerminalStateMethods['shouldRestoreHeadlessGraph']>
  ): ReturnType<TransitionGraphReloadToTerminalStateMethods['shouldRestoreHeadlessGraph']>

  protected abstract transitionGraphReloadToTerminalState(
    ...args: Parameters<
      TransitionGraphReloadToTerminalStateMethods['transitionGraphReloadToTerminalState']
    >
  ): ReturnType<TransitionGraphReloadToTerminalStateMethods['transitionGraphReloadToTerminalState']>

  markRendererReloading(windowId: number): RuntimeRendererReloadFence | null {
    if (
      windowId !== HEADLESS_RUNTIME_WINDOW_ID &&
      this.authoritativeWindowId === HEADLESS_RUNTIME_WINDOW_ID &&
      this.headlessGraphFallbackAvailable
    ) {
      this.attachWindow(windowId)
      const revision = this.graphReloadLifecycle.getActiveRevision()
      return this.authoritativeWindowId === windowId && revision !== null
        ? { revision, recovery: 'headless' }
        : null
    }
    if (windowId !== this.authoritativeWindowId) {
      return null
    }
    if (this.graphStatus === 'reloading') {
      return {
        revision: this.graphReloadLifecycle.begin(windowId),
        recovery: this.shouldRestoreHeadlessGraph(windowId) ? 'headless' : 'reloading'
      }
    }
    if (this.graphStatus !== 'ready') {
      return null
    }
    return { revision: this.beginGraphReload(windowId), recovery: 'renderer' }
  }

  protected beginGraphReload(windowId: number): number {
    const titleAuthority = this.captureSessionTitleAuthority()
    // Compare incarnations against the rebuilt graph before staling proven process identities.
    this.terminalIdentity.advanceRendererEpoch()
    this.graphStatus = 'reloading'
    const revision = this.graphReloadLifecycle.begin(windowId)
    this.setTerminalSideEffectConsumerAvailable(false)
    this.rememberDetachedPreAllocatedLeaves()
    // A null incarnation is safe within one graph diff, but cannot prove a same-id PTY survived a renderer reload.
    for (const [ptyId, retained] of this.handleByPtyIncarnation) {
      if (retained.incarnationId === null) {
        this.invalidatePtyIncarnationHandle(ptyId)
      }
    }
    this.terminalIdentity.clearHandles()
    this.terminalIdentity.clearLeafBindings()
    // Preserve CLI handles and incarnation waiters across reload; graph adoption may rejoin the same PTY.
    this.refreshWritableFlags()
    this.republishSessionTitleAuthorityChanges(titleAuthority)
    return revision
  }

  markGraphReady(windowId: number): void {
    if (windowId !== this.authoritativeWindowId) {
      return
    }
    this.graphReloadLifecycle.settleActive('success')
    if (windowId !== HEADLESS_RUNTIME_WINDOW_ID) {
      this.headlessGraphFallbackAvailable = false
      this.pendingHeadlessPromotionWindowId = null
    }
    this.graphStatus = 'ready'
    this.setTerminalSideEffectConsumerAvailable(windowId !== HEADLESS_RUNTIME_WINDOW_ID)
    this.refreshWritableFlags()
  }

  protected handleGraphReloadTimeout(windowId: number): void {
    if (windowId !== this.authoritativeWindowId || this.graphStatus !== 'reloading') {
      return
    }
    this.transitionGraphReloadToTerminalState(windowId)
  }
}

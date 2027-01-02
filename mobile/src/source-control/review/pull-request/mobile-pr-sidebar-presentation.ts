import type { PrSidebarState } from './mobile-pr-sidebar-state'

// Keep sidebar decisions pure and RN-free for Node tests.

export type PrSidebarPresentationMode = 'inline' | 'overlay'

// Dock only when measured wide row preserves usable main column; otherwise overlay.
export function resolvePresentationMode(
  isWideLayout: boolean,
  canDock = isWideLayout
): PrSidebarPresentationMode {
  return isWideLayout && canDock ? 'inline' : 'overlay'
}

// Show PR trigger only in overlay mode, on any GitHub repo; no-PR branches open create/empty state instead of hiding entry point.
export function shouldShowTrigger(args: {
  isGithubRepo: boolean
  isWideLayout: boolean
  canDock?: boolean
}): boolean {
  const isDocked = args.isWideLayout && (args.canDock ?? args.isWideLayout)
  return args.isGithubRepo && !isDocked
}

export type PrSidebarRenderBranch = 'loading' | 'error' | 'blocked' | 'ready' | 'none' | 'hidden'

// Maps the controller's state machine to a render branch the shell switches on.
export function prSidebarRenderBranch(state: PrSidebarState): PrSidebarRenderBranch {
  return state.kind
}

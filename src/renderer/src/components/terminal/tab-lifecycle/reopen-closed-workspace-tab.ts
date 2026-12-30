import { isViewEntry } from '@/store/slices/ui/workspace-navigation-history'
import { useAppStore } from '@/store'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { afterPendingWorkspaceAsks } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { withTimeout } from '../../../../../shared/concurrency/promise-timeout-fallback'
import type { ClosedChatTabSnapshot } from '@/store/slices/tabs/recently-closed-chat-tabs'

/** A close or host that never answers must not leave the shortcut dead. */
const PENDING_ASK_WAIT_MS = 5_000
const REOPEN_TURN_LIMIT_MS = 30_000

/** Set while a press waits on a host. A newer chat open cancels an older one, so presses take turns. */
let reopening: Promise<void> | undefined

export function reopenClosedWorkspaceTab(activeWorktreeId: string | null): void {
  const state = useAppStore.getState()
  // Closing the last tab lands on welcome without discarding the workspace navigation entry.
  const previous = state.worktreeNavHistory[state.worktreeNavHistoryIndex]
  const worktreeId =
    activeWorktreeId ?? (typeof previous === 'string' && !isViewEntry(previous) ? previous : null)
  if (!worktreeId) {
    return
  }
  // The floating workspace reopens in its panel and never takes over the window.
  const inWindow = !activeWorktreeId || activeWorktreeId === state.activeWorktreeId
  const reveal = (): void => {
    // Read now: a close this press waited for may have emptied the workspace since.
    if (inWindow && !useAppStore.getState().activeWorktreeId) {
      // Same activation as history replay: entries may be folder workspace keys, and this is a user open.
      activateAndRevealWorkspace(worktreeId, { navigationIntent: 'user-open' })
    }
  }
  const reopen = (): Promise<void> | void => {
    // A tab joins the closed list once main answers its close.
    const closing = pendingAsks(worktreeId, 'close')
    return closing
      ? closing.then(() => reopenNewest(worktreeId, reveal))
      : reopenNewest(worktreeId, reveal)
  }
  const running = reopening ? reopening.then(reopen) : reopen()
  if (!running) {
    return
  }
  const settled = withTimeout(
    running.catch((error: unknown) => console.warn('[closed-tab-reopen] reopen failed:', error)),
    REOPEN_TURN_LIMIT_MS,
    undefined
  ).finally(() => {
    if (reopening === settled) {
      reopening = undefined
    }
  })
  reopening = settled
}

/** Undefined when main has nothing left to answer, so the press can act at once. */
function pendingAsks(worktreeId: string, kind: 'open' | 'close'): Promise<void> | undefined {
  let answered = false
  const asks = new Promise<void>((resolve) =>
    afterPendingWorkspaceAsks(worktreeId, kind, () => {
      answered = true
      resolve()
    })
  )
  return answered ? undefined : withTimeout(asks, PENDING_ASK_WAIT_MS, undefined)
}

function reopenNewest(worktreeId: string, reveal: () => void): Promise<void> | void {
  const state = useAppStore.getState()
  return showReopened(worktreeId, state.reopenClosedTab(worktreeId), reveal)
}

function showReopened(
  worktreeId: string,
  taken: boolean | ClosedChatTabSnapshot,
  reveal: () => void
): Promise<void> | void {
  if (typeof taken === 'object') {
    // Opening a chat shows its workspace itself, once its host answers.
    return reopenChat(worktreeId, taken, reveal)
  }
  if (taken) {
    reveal()
  }
}

async function reopenChat(
  worktreeId: string,
  chat: ClosedChatTabSnapshot,
  reveal: () => void
): Promise<void> {
  // A tab the previous press reopened takes focus as it lands, which would cancel this chat's open.
  await pendingAsks(worktreeId, 'open')
  const { reopenClosedChatTab } = await import('./reopen-closed-chat-tab')
  const outcome = await reopenClosedChatTab(worktreeId, chat)
  if (outcome === 'gone') {
    await reopenNewest(worktreeId, reveal)
  } else if (outcome === 'superseded') {
    useAppStore.getState().recordClosedChatTab(worktreeId, chat)
  }
}

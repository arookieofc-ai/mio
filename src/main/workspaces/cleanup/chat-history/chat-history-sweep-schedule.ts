import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import type {
  WorkspaceCleanupRun,
  WorkspaceCleanupRunTrigger
} from '../../../../shared/workspace-cleanup/workspace-cleanup-run'
import { deleteChatHistoryOfDeletedWorkspaces } from './deleted-workspace-chat-history'

// Listing every transcript costs a stat and a cache read per file, so hourly runs sweep chats less often.
const HOURLY_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000
const CHAT_HISTORY_SWEEP_BUDGET_MS = 5 * 60_000

/** When a cleanup run also sweeps chat history of deleted workspaces, and the sweep itself. */
export class ChatHistorySweepSchedule {
  private lastSweptAt = 0
  private resumeAfter: string | null = null

  constructor(private readonly store: RuntimeStore) {}

  isOn(): boolean {
    return this.store.getSettings().deleteChatHistoryWithWorkspace === true
  }

  isDue(trigger: WorkspaceCleanupRunTrigger, now: number): boolean {
    return (
      this.isOn() &&
      (trigger !== 'hourly' ||
        this.resumeAfter !== null ||
        now - this.lastSweptAt >= HOURLY_SWEEP_INTERVAL_MS)
    )
  }

  /** When an hourly run next sweeps; startup, settings, Clean up now and the CLI always do. */
  hourlyDueAt(): number {
    return this.resumeAfter !== null ? 0 : this.lastSweptAt + HOURLY_SWEEP_INTERVAL_MS
  }

  /** Undefined when not due or when the scan failed: that is not a failed cleanup run, and the next run tries again. */
  async sweepIfDue(
    trigger: WorkspaceCleanupRunTrigger,
    now: number,
    signal: AbortSignal
  ): Promise<WorkspaceCleanupRun['chatHistory']> {
    if (!this.isDue(trigger, now) || signal.aborted) {
      return undefined
    }
    try {
      const started = performance.now()
      const swept = await deleteChatHistoryOfDeletedWorkspaces(this.store, signal, {
        resumeAfter: this.resumeAfter ?? undefined,
        budgetEndsAt: started + CHAT_HISTORY_SWEEP_BUDGET_MS
      })
      this.resumeAfter = swept.resumeAfter ?? null
      if (this.resumeAfter === null) {
        this.lastSweptAt = now
      }
      return {
        deleted: swept.deleted,
        failed: swept.failed,
        freedBytes: swept.freedBytes,
        ...(swept.codexReconciliation ? { codexReconciliation: swept.codexReconciliation } : {})
      }
    } catch (error) {
      console.warn('[workspace-cleanup] Chat history sweep failed', error)
      return undefined
    }
  }
}

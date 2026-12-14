import type { AppState } from '../../types'
import { getFirstTerminalTabOwnerWorktreeId } from '../../terminals/ownership/terminal-tab-owner-index'
import { buildAgentNotificationId } from '../../../../../shared/agent-status/presentation/agent-notification-id'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { resolveTerminalNotificationOwner } from '@/attention/notification-subject-owner'
import { notificationExecutionHostForOwner } from '../../../../../shared/notifications/notification-source'
import { notificationDeliveryId } from '../../../../../shared/notifications/notification-delivery-id'

export function resolvePaneKeyWorktreeIdFromTabs(state: AppState, paneKey: string): string | null {
  const parsed = parsePaneKey(paneKey)
  return parsed && state.tabsByWorktree
    ? getFirstTerminalTabOwnerWorktreeId(state.tabsByWorktree, parsed.tabId)
    : null
}

export function collectAcknowledgedAgentNotificationId({
  state,
  ids,
  fallbackWorktreeId,
  paneKey,
  ptyId,
  stateStartedAt,
  previousAckAt
}: {
  state: AppState
  ids: Set<string>
  fallbackWorktreeId: string | null | undefined
  paneKey: string
  ptyId?: string | null
  stateStartedAt: number | null | undefined
  previousAckAt: number
}): void {
  if (typeof stateStartedAt !== 'number' || previousAckAt >= stateStartedAt) {
    return
  }
  const worktreeId = resolvePaneKeyWorktreeIdFromTabs(state, paneKey) ?? fallbackWorktreeId
  if (!worktreeId) {
    return
  }
  const id = buildAgentNotificationId({ worktreeId, paneKey, stateStartedAt })
  if (id) {
    const owner = resolveTerminalNotificationOwner(state, worktreeId, { paneKey, ptyId })
    if (owner) {
      ids.add(notificationDeliveryId(id, notificationExecutionHostForOwner(owner)))
    }
  }
}

export function usableTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Newest turn timestamp an unread check can compare against for one agent row. */
export function latestAgentTurnTimestamp(entry: {
  stateStartedAt?: number
  stateHistory?: { startedAt?: number }[]
}): number {
  let latest = usableTimestamp(entry.stateStartedAt)
  // Why history too: Activity renders one event per stateHistory entry, each with its own unread check.
  for (const history of entry.stateHistory ?? []) {
    latest = Math.max(latest, usableTimestamp(history.startedAt))
  }
  return latest
}

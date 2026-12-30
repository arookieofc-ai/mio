import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { withoutPtyBindings } from '../terminal-state/wsl-move-session-rewrite'
import { filterWorkspaceSessionTabs } from '../../../../shared/workspace-session/workspace-session-tab-filter'
import { WORKSPACE_SESSION_FIELD_OWNERSHIP } from '../../../../shared/workspace-session/workspace-session-host-field-ownership'
import {
  mergeWorkspaceSessionArrayField,
  mergeWorkspaceSessionRecordField
} from '../../../../shared/workspace-session/workspace-session-host-records'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import {
  filterWorkspaceRows,
  workspaceIdsNamedByPartition
} from '../../../../shared/workspace-session/workspace-session-stranded-partition-adoption'
import type { WslMoveRewriteScope } from './wsl-move-rewrite-scope'

import type {
  WslMoveCutover,
  WslMoveFocusBeforePause
} from '../../../../shared/wsl-move/wsl-move-cutover'
import { withWslMoveSeededViewState } from './wsl-move-seeded-view-state'
import {
  wslMoveReleasedSessionFocusPatch,
  wslMoveSessionGlobalsPatch
} from '../../../../shared/wsl-move/wsl-move-session-focus'

// Restart hints for local PTYs; the host decides what to start for its own terminals.
const UNSEEDED_FIELDS: ReadonlySet<string> = new Set(['activeWorktreeIdsOnShutdown'])

export type WslMoveHostSessionSeed = {
  session: WorkspaceSessionState
  workspaceIds: string[]
}

export function wslMoveHostSessionSeed(
  carried: WorkspaceSessionState,
  existing: WorkspaceSessionState,
  scope: WslMoveRewriteScope,
  alreadySeeded: ReadonlySet<string> = new Set()
): WslMoveHostSessionSeed | null {
  const published = workspaceIdsNamedByPartition(existing)
  const stripped = withoutChatTabs(withoutPtyBindings(carried))
  const seeded = new Set(
    [...workspaceIdsNamedByPartition(stripped)].filter(
      (workspaceId) =>
        scope.inScope(workspaceId) && !published.has(workspaceId) && !alreadySeeded.has(workspaceId)
    )
  )
  if (seeded.size === 0) {
    return null
  }
  const rows = filterWorkspaceRows(stripped, (workspaceId) => seeded.has(workspaceId))
  const next = structuredClone(existing)
  for (const [field, ownership] of Object.entries(WORKSPACE_SESSION_FIELD_OWNERSHIP)) {
    if (
      !isSessionField(field) ||
      ownership === 'global' ||
      ownership === 'hostPrivate' ||
      UNSEEDED_FIELDS.has(field)
    ) {
      continue
    }
    if (ownership === 'worktreeArray') {
      mergeWorkspaceSessionArrayField(next, field, rows)
    } else {
      mergeWorkspaceSessionRecordField(next, field, rows)
    }
  }
  return { session: next, workspaceIds: [...seeded] }
}

function isSessionField(field: string): field is keyof WorkspaceSessionState {
  return Object.hasOwn(WORKSPACE_SESSION_FIELD_OWNERSHIP, field)
}

function isChatTab(tab: Pick<Tab, 'contentType'>): boolean {
  return tab.contentType === 'agent-session'
}

function withoutChatTabs(session: WorkspaceSessionState): WorkspaceSessionState {
  const chatIds = new Set(
    Object.values(session.unifiedTabs ?? {}).flatMap((tabs) =>
      tabs.filter(isChatTab).map((tab) => tab.id)
    )
  )
  if (chatIds.size === 0) {
    return session
  }
  const filtered = filterWorkspaceSessionTabs(session, (_owner, tab) => !isChatTab(tab))
  return {
    ...filtered,
    ...(session.sleepingAgentSessionsByPaneKey
      ? {
          sleepingAgentSessionsByPaneKey: Object.fromEntries(
            Object.entries(session.sleepingAgentSessionsByPaneKey).filter(
              ([, record]) => !record.tabId || !chatIds.has(record.tabId)
            )
          )
        }
      : {})
  }
}

export type WslMoveSessionRewrite = { scope: WslMoveRewriteScope } & (
  | { kind: 'focus'; focusBeforePause?: WslMoveFocusBeforePause }
  | { kind: 'release' }
  | { kind: 'seed'; cutover: Readonly<WslMoveCutover> }
)

export function prepareWslMoveSessionRewrite(
  command: WslMoveSessionRewrite,
  local: WorkspaceSessionState,
  current: WorkspaceSessionState
): WslMoveHostSessionSeed | null {
  const { scope } = command
  if (command.kind === 'seed') {
    const { cutover } = command
    const carried = cutover.manifest.payload.dormantState?.workspaceSession
    if (!carried) {
      return null
    }
    const seed = wslMoveHostSessionSeed(
      carried,
      current,
      scope,
      new Set(cutover.seededHostWorkspaceIds)
    )
    if (!seed) {
      return null
    }
    const session =
      withWslMoveSeededViewState(
        seed.session,
        local,
        { ...scope, destinationEnvironmentId: cutover.destinationEnvironmentId },
        new Set(seed.workspaceIds)
      ) ?? seed.session
    return { session, workspaceIds: seed.workspaceIds }
  }
  const cleared = !local.activeWorktreeId && !local.activeWorkspaceKey
  const patch =
    command.kind === 'release'
      ? wslMoveReleasedSessionFocusPatch(local, scope)
      : wslMoveSessionGlobalsPatch(
          cleared && command.focusBeforePause ? { ...local, ...command.focusBeforePause } : local,
          scope
        )
  return patch ? { session: { ...local, ...patch }, workspaceIds: [] } : null
}

import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { withoutPtyBindings } from '../terminal-state/wsl-move-session-rewrite'
import { filterWorkspaceSessionTabs } from '../../../../shared/workspace-session/workspace-session-tab-filter'
import { WORKSPACE_SESSION_FIELD_OWNERSHIP } from '../../../../shared/workspace-session/workspace-session-host-field-ownership'
import {
  mergeWorkspaceSessionArrayField,
  mergeWorkspaceSessionRecordField
} from '../../../../shared/workspace-session/workspace-session-host-records'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../../../../shared/workspace-session/workspace-session-state-types'
import {
  filterWorkspaceRows,
  workspaceIdsNamedByPartition
} from '../../../../shared/workspace-session/workspace-session-stranded-partition-adoption'
import {
  parseWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../../shared/workspace/identity/workspace-scope'
import type { WslMoveRewriteScope } from './wsl-move-rewrite-scope'

type SessionGlobals = Pick<
  WorkspaceSessionState,
  'activeWorktreeId' | 'activeWorkspaceKey' | 'activeWorkspaceExecutionHostId'
>

export function wslMoveSessionGlobalsPatch(
  session: SessionGlobals,
  scope: WslMoveRewriteScope
): WorkspaceSessionPatch | null {
  const host = session.activeWorkspaceExecutionHostId
  // Focus already on a host (the WSL one included) names that host's ids, not the moved local ones.
  if (host && host !== LOCAL_EXECUTION_HOST_ID) {
    return null
  }
  const worktreeId = session.activeWorktreeId
  const key = session.activeWorkspaceKey
  const movedWorktree = worktreeId ? scope.inScope(worktreeId) : false
  const movedKey = key ? scope.inScope(key) : false
  if (!movedWorktree && !movedKey) {
    return null
  }
  const parsedKey = key && movedKey ? parseWorkspaceKey(key) : null
  return {
    activeWorkspaceExecutionHostId: scope.destinationHostId,
    ...(worktreeId && movedWorktree ? { activeWorktreeId: scope.worktreeId(worktreeId) } : {}),
    ...(parsedKey?.type === 'worktree'
      ? {
          activeWorkspaceKey: worktreeWorkspaceKey(scope.worktreeId(parsedKey.worktreeId))
        }
      : {})
  }
}

export function wslMoveReleasedSessionFocusPatch(
  session: SessionGlobals & Pick<WorkspaceSessionState, 'tabsByWorktree'>,
  scope: WslMoveRewriteScope
): WorkspaceSessionPatch | null {
  if (session.activeWorkspaceExecutionHostId !== scope.destinationHostId) {
    return null
  }
  const hostWorktreeId = session.activeWorktreeId
  const key = session.activeWorkspaceKey
  const releasedWorktree = hostWorktreeId ? scope.inScope(hostWorktreeId) : false
  if (!releasedWorktree && !(key && scope.inScope(key))) {
    return null
  }
  if (!releasedWorktree) {
    // A folder workspace keeps its id on the host; only the host changes back.
    return { activeWorkspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID }
  }
  const localWorktreeId =
    Object.keys(session.tabsByWorktree).find(
      (id) => id !== hostWorktreeId && scope.worktreeId(id) === hostWorktreeId
    ) ?? null
  return {
    activeWorkspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    activeWorktreeId: localWorktreeId,
    activeWorkspaceKey: localWorktreeId ? worktreeWorkspaceKey(localWorktreeId) : null
  }
}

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

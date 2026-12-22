// L80: emulate the PTY host's binding commit before registration: bind-first in layout-owner builds, store.persistPtyBinding with the switch off.
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import type { RuntimePtyController } from '../lifecycle/runtime-pty-controller-contract'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { asProfileSessionStore, storeOf } from './profile-session-store.test-fixture'
import type { PersistPtyBindingArgs } from '../../../persistence/loading-store/terminal-bindings/pty-binding-persistence'
import { reusedTerminalIdUnbinding } from '../../../persistence/loading-store/terminal-bindings/reused-terminal-id-unbind'
import { layoutContainsLeafId } from '../../../../shared/workspace-layout/terminal-topology/terminal-pane-tree'
import type { MioRuntimeService } from '../../mio-runtime'

export type BoundPane = {
  worktreeId: string
  tabId: string
  leafId: string
  ptyId: string
  viewMode?: 'chat' | 'terminal'
  incarnationId?: string
}

function stampedSession(
  session: WorkspaceSessionState,
  pane: BoundPane,
  incarnationId: string
): WorkspaceSessionState {
  const next = { ...session, ...reusedTerminalIdUnbinding(session, { ...pane, incarnationId }) }
  return {
    ...next,
    terminalPtyIncarnationsByPaneKey: {
      ...next.terminalPtyIncarnationsByPaneKey,
      [`${pane.tabId}:${pane.leafId}`]: incarnationId
    }
  }
}

export function withBoundPane(
  given: WorkspaceSessionState,
  pane: BoundPane
): WorkspaceSessionState {
  const session = pane.incarnationId ? stampedSession(given, pane, pane.incarnationId) : given
  const tabs = session.tabsByWorktree[pane.worktreeId] ?? []
  const hasTab = tabs.some((tab) => tab.id === pane.tabId)
  const layout = session.terminalLayoutsByTabId[pane.tabId]
  const leaf = { type: 'leaf' as const, leafId: pane.leafId }
  const root = !layout?.root
    ? leaf
    : layoutContainsLeafId(layout.root, pane.leafId)
      ? layout.root
      : { type: 'split' as const, direction: 'vertical' as const, first: layout.root, second: leaf }
  return {
    ...session,
    tabsByWorktree: {
      ...session.tabsByWorktree,
      [pane.worktreeId]: hasTab
        ? tabs
        : [
            ...tabs,
            {
              id: pane.tabId,
              ptyId: pane.ptyId,
              worktreeId: pane.worktreeId,
              title: 'Terminal',
              customTitle: null,
              color: null,
              sortOrder: tabs.length,
              createdAt: 1,
              ...(pane.viewMode ? { viewMode: pane.viewMode } : {})
            }
          ]
    },
    terminalLayoutsByTabId: {
      ...session.terminalLayoutsByTabId,
      [pane.tabId]: {
        ...layout,
        activeLeafId: layout?.activeLeafId ?? pane.leafId,
        expandedLeafId: layout?.expandedLeafId ?? null,
        root,
        ptyIdsByLeafId: { ...layout?.ptyIdsByLeafId, [pane.leafId]: pane.ptyId }
      }
    }
  }
}

/** Bind before registration, creating an in-memory session when absent; no-op with the switch off. */
export function bindPaneFirst(runtime: MioRuntimeService, pane: BoundPane, hostId = 'local'): void {
  if (!MIO_LAYOUT_OWNER_IS_MAIN) {
    return
  }
  const store = storeOf(runtime)
  if (!store) {
    throw new Error('bindPaneFirst needs a runtime with a store: main binds panes in its layout')
  }
  const session = asProfileSessionStore(store, hostId)
  const current = session.get(hostId)
  session.set(withBoundPane(current, pane), hostId)
}

export function movePaneFirst(
  runtime: MioRuntimeService,
  fromTabId: string,
  pane: BoundPane,
  hostId = 'local'
): void {
  if (!MIO_LAYOUT_OWNER_IS_MAIN) {
    return
  }
  const store = storeOf(runtime)
  const session = store?.getWorkspaceSession?.(hostId)
  if (!store?.setWorkspaceSession || !session) {
    throw new Error('movePaneFirst needs a pane bindPaneFirst bound')
  }
  const { [fromTabId]: _left, ...layouts } = session.terminalLayoutsByTabId
  store.setWorkspaceSession(
    {
      ...session,
      tabsByWorktree: {
        ...session.tabsByWorktree,
        [pane.worktreeId]: (session.tabsByWorktree[pane.worktreeId] ?? []).filter(
          (tab) => tab.id !== fromTabId
        )
      },
      terminalLayoutsByTabId: layouts
    },
    hostId
  )
  bindPaneFirst(runtime, pane, hostId)
}

export function registerBoundPty(
  runtime: MioRuntimeService,
  ptyId: string,
  worktreeId: string,
  connectionId: string | null,
  binding: { tabId: string; leafId: string } & Record<string, unknown>
): void {
  const { incarnationId } = binding
  bindPaneFirst(runtime, {
    worktreeId,
    tabId: binding.tabId,
    leafId: binding.leafId,
    ptyId,
    ...(typeof incarnationId === 'string' ? { incarnationId } : {})
  })
  runtime.registerPty(ptyId, worktreeId, connectionId, binding)
}

export function committingSpawn<
  Args extends { worktreeId?: string; tabId?: string; leafId?: string },
  Result extends { id: string; incarnationId?: string }
>(
  runtime: MioRuntimeService,
  spawn: (args: Args) => Promise<Result>,
  hostId = 'local'
): (args: Args) => Promise<Result> {
  return async (args) => {
    const result = await spawn(args)
    if (args.worktreeId && args.tabId && args.leafId && typeof result?.id === 'string') {
      if (MIO_LAYOUT_OWNER_IS_MAIN) {
        bindPaneFirst(
          runtime,
          {
            worktreeId: args.worktreeId,
            tabId: args.tabId,
            leafId: args.leafId,
            ptyId: result.id
          },
          hostId
        )
      } else {
        // Window-owner builds: the spawn commit persists the host binding through the store.
        const store = storeOf(runtime) as {
          persistPtyBinding?: (input: PersistPtyBindingArgs, hostId?: string) => Promise<boolean>
        } | null
        await store?.persistPtyBinding?.(
          {
            worktreeId: args.worktreeId,
            tabId: args.tabId,
            leafId: args.leafId,
            ptyId: result.id,
            ...(typeof result.incarnationId === 'string'
              ? { incarnationId: result.incarnationId }
              : {})
          },
          hostId
        )
      }
    }
    return result
  }
}

const uncommittedControllers = new WeakSet<RuntimePtyController>()

export function leaveSpawnsUncommitted(controller: RuntimePtyController): RuntimePtyController {
  uncommittedControllers.add(controller)
  return controller
}

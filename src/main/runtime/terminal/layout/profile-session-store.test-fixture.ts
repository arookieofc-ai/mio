// Model profile sessions by host, including routed layout commands and write notifications.
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { getDefaultWorkspaceSession } from '../../../../shared/mio-profiles/constants'
import type { LayoutCommand } from '../../../../shared/workspace-layout/workspace-layout-command-types'
import { resolveHostId } from '../../../persistence/loading-store/workspace-sessions/session-host-partitions'
import { applyCommandToSession } from '../../../persistence/terminal-topology/pane-admission/terminal-pane-admission'
import type { MioRuntimeService } from '../../mio-runtime'
import type { Store } from '../../../persistence/loading-store/store'
import type { RuntimeStore } from '../../construction/runtime-store-contract'

export type SessionStore = {
  persistPtyBinding?: Store['persistPtyBinding']
  getWorkspaceSession?: (hostId?: string) => WorkspaceSessionState | null | undefined
  setWorkspaceSession?: (session: WorkspaceSessionState, hostId?: string) => void
  getWorkspaceSessionHostIds?: () => readonly string[]
  applyLayoutCommand?: (command: LayoutCommand, hostIds?: readonly string[]) => Promise<unknown>
} & Pick<RuntimeStore, 'onWorkspaceSessionWritten'>

type WriteListener = Parameters<NonNullable<RuntimeStore['onWorkspaceSessionWritten']>>[0]

// The partitions a store without its own host list has had panes bound in.
const boundHostIdsByStore = new WeakMap<SessionStore, Set<string>>()

const installedSessionStores = new WeakSet<SessionStore>()
const installedLayoutApplies = new WeakSet<SessionStore>()
const writeListenersByStore = new WeakMap<SessionStore, Set<WriteListener>>()

function announceWrite(store: SessionStore, hostId: string | undefined): void {
  for (const listener of writeListenersByStore.get(store) ?? []) {
    listener(resolveHostId(hostId))
  }
}

export function storeOf(runtime: MioRuntimeService): SessionStore | null {
  return runtime['store'] ?? null
}

/** Supply missing profile session APIs, track host partitions, and retain state for fixture cleanup. */
export function asProfileSessionStore(
  store: SessionStore,
  hostId: string
): {
  get: (host: string) => WorkspaceSessionState
  set: (session: WorkspaceSessionState, host: string) => void
} {
  if (!store.getWorkspaceSession || !store.setWorkspaceSession) {
    installedSessionStores.add(store)
    const sessions = new Map<string, WorkspaceSessionState>()
    store.getWorkspaceSession = (host = 'local') =>
      sessions.get(host) ?? getDefaultWorkspaceSession()
    store.setWorkspaceSession = (next, host = 'local') => {
      sessions.set(host, next)
      announceWrite(store, host)
    }
  }
  if (!store.getWorkspaceSessionHostIds) {
    const hostIds = new Set<string>()
    boundHostIdsByStore.set(store, hostIds)
    store.getWorkspaceSessionHostIds = () => [...hostIds]
  }
  const { getWorkspaceSession, setWorkspaceSession } = store
  if (!store.applyLayoutCommand) {
    installedLayoutApplies.add(store)
    store.applyLayoutCommand = async (command, hostIds = []) => {
      const host = resolveHostId(hostIds[0])
      const change = applyCommandToSession(
        host,
        getWorkspaceSession(host) ?? getDefaultWorkspaceSession(),
        command
      )
      if (change.session) {
        setWorkspaceSession(change.session, host)
      }
      return change.value
    }
  }
  boundHostIdsByStore.get(store)?.add(hostId)
  return {
    get: (host) => getWorkspaceSession(host) ?? getDefaultWorkspaceSession(),
    set: (session, host) => setWorkspaceSession(session, host)
  }
}

import type {
  DashboardApi,
  TerminalPreviewApi
} from '../../../../../shared/desktop-api/api/window-ui/dashboard-api'
import type {
  DashboardRevealAgentArgs,
  DashboardSnapshot
} from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import { remoteRuntimeTerminalPreviewApi } from '../../../components/dashboard/terminal-preview/transport/remote-runtime-terminal-preview-api'

export function createWebDashboardApi(): DashboardApi {
  const snapshotListeners = new Set<(snapshot: DashboardSnapshot) => void>()
  const snapshotRequestListeners = new Set<() => void>()
  const revealListeners = new Set<(args: DashboardRevealAgentArgs) => void>()
  const ackListeners = new Set<(paneKey: string, intent: 'view' | 'explicit') => void>()
  const popoutListeners = new Set<(open: boolean) => void>()
  let latestSnapshot: DashboardSnapshot | null = null

  return {
    // Tauri renders the Agent Dashboard in-window via AgentDashboardDrawer.
    openPopout: async () => {
      for (const listener of snapshotRequestListeners) {
        listener()
      }
    },
    publishSnapshot: async (snapshot) => {
      latestSnapshot = snapshot
      for (const listener of snapshotListeners) {
        listener(snapshot)
      }
    },
    getPopoutOpen: () => Promise.resolve(false),
    onPopoutOpenChanged: (callback) => {
      popoutListeners.add(callback)
      return () => popoutListeners.delete(callback)
    },
    onSnapshotRequested: (callback) => {
      snapshotRequestListeners.add(callback)
      return () => snapshotRequestListeners.delete(callback)
    },
    onRevealAgent: (callback) => {
      revealListeners.add(callback)
      return () => revealListeners.delete(callback)
    },
    onAckAgent: (callback) => {
      ackListeners.add(callback)
      return () => ackListeners.delete(callback)
    },
    requestSnapshot: async () => {
      if (latestSnapshot) {
        for (const listener of snapshotListeners) {
          listener(latestSnapshot)
        }
      }
      for (const listener of snapshotRequestListeners) {
        listener()
      }
    },
    onSnapshot: (callback) => {
      snapshotListeners.add(callback)
      if (latestSnapshot) {
        callback(latestSnapshot)
      }
      return () => snapshotListeners.delete(callback)
    },
    revealAgent: async (args) => {
      for (const listener of revealListeners) {
        listener(args)
      }
    },
    ackAgent: async (paneKey, intent) => {
      for (const listener of ackListeners) {
        listener(paneKey, intent)
      }
    }
  }
}

export function createWebTerminalPreviewApi(): TerminalPreviewApi {
  return remoteRuntimeTerminalPreviewApi
}

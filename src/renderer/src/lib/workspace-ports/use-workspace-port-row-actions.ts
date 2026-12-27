import { useCallback } from 'react'
import { toast } from 'sonner'
import type { WorkspacePort } from '../../../../shared/workspace/ports/workspace-ports'
import { useAppStore } from '@/store'
import { useWorktreeRuntimeTarget } from '@/runtime/rpc/targets/use-worktree-runtime-target'
import {
  canStopWorkspacePort,
  killWorkspacePortForTarget,
  openWorkspacePortInBrowser,
  refreshWorkspacePortScanAfterStop
} from './workspace-port-actions'
import { resolvePortOpenInMioBrowser } from './workspace-port-browser-open'
import { useLocalhostLabelRouteForPort } from './workspace-port-localhost-label-selector'
import { addressForPort } from './workspace-port-urls'

type PortActionHandler = (event: React.MouseEvent<HTMLButtonElement>) => void

export function useWorkspacePortRowActions({
  port,
  activeWorktreeId,
  messages
}: {
  port: WorkspacePort
  activeWorktreeId?: string | null
  messages: {
    openFailure: string
    copied: string
    copyFailure: string
    stopped: string
    refreshFailure: string
  }
}): {
  handleOpen: PortActionHandler
  handleCopy: PortActionHandler
  handleStop: PortActionHandler
} {
  const settings = useAppStore((state) => state.settings)
  const createBrowserTab = useAppStore((state) => state.createBrowserTab)
  const setRemoteBrowserPageHandle = useAppStore((state) => state.setRemoteBrowserPageHandle)
  const replaceWorkspacePortScans = useAppStore((state) => state.replaceWorkspacePortScans)
  const setWorkspacePortScanRefreshing = useAppStore(
    (state) => state.setWorkspacePortScanRefreshing
  )
  const recordFeatureInteraction = useAppStore((state) => state.recordFeatureInteraction)
  const localhostLabelRoute = useLocalhostLabelRouteForPort(port)
  const runtimeTarget = useWorktreeRuntimeTarget(
    port.kind === 'workspace' ? port.owner.worktreeId : activeWorktreeId
  )
  const { openFailure, copied, copyFailure, stopped, refreshFailure } = messages

  const handleOpen = useCallback<PortActionHandler>(
    (event) => {
      event.stopPropagation()
      recordFeatureInteraction('ports')
      const openInMioBrowser = resolvePortOpenInMioBrowser({
        settings,
        // Keyboard activation has no pointer modifier intent for the system-browser escape hatch.
        event: event.detail > 0 ? event : null,
        isMac: navigator.userAgent.includes('Mac')
      })
      void openWorkspacePortInBrowser({
        port,
        activeWorktreeId,
        runtimeTarget,
        createBrowserTab,
        setRemoteBrowserPageHandle,
        openInMioBrowser,
        localhostLabelRoute
      }).then((result) => {
        if (!result.ok) {
          toast.error(openFailure, { description: result.reason })
        }
      })
    },
    [
      activeWorktreeId,
      createBrowserTab,
      localhostLabelRoute,
      openFailure,
      port,
      recordFeatureInteraction,
      runtimeTarget,
      settings,
      setRemoteBrowserPageHandle
    ]
  )

  const handleCopy = useCallback<PortActionHandler>(
    (event) => {
      event.stopPropagation()
      recordFeatureInteraction('ports')
      void (async () => {
        try {
          await window.api.ui.writeClipboardText(addressForPort(port))
          toast.success(copied)
        } catch {
          toast.error(copyFailure)
        }
      })()
    },
    [copied, copyFailure, port, recordFeatureInteraction]
  )

  const handleStop = useCallback<PortActionHandler>(
    (event) => {
      event.stopPropagation()
      if (!canStopWorkspacePort(port)) {
        return
      }
      recordFeatureInteraction('ports')
      const run = async (): Promise<void> => {
        const result = await killWorkspacePortForTarget(runtimeTarget, {
          repoId: port.owner.repoId,
          pid: port.pid,
          port: port.port
        })
        if (!result.ok) {
          toast.error(result.reason)
          return
        }
        toast.success(stopped)
        const refreshResult = await refreshWorkspacePortScanAfterStop({
          runtimeTarget,
          replaceWorkspacePortScans,
          getWorkspacePortScansByKey: () => useAppStore.getState().workspacePortScansByKey,
          setWorkspacePortScanRefreshing
        })
        if (!refreshResult.ok) {
          toast.error(refreshFailure, { description: refreshResult.reason })
        }
      }
      void run()
    },
    [
      port,
      recordFeatureInteraction,
      refreshFailure,
      replaceWorkspacePortScans,
      runtimeTarget,
      setWorkspacePortScanRefreshing,
      stopped
    ]
  )

  return { handleOpen, handleCopy, handleStop }
}

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  killWorkspacePortOnExecutionHost,
  scanWorkspacePortsOnExecutionHost,
  type HostScopedPortHost
} from '@/lib/workspace-ports/workspace-port-scan-client'
import type {
  WorkspacePort,
  WorkspacePortHostScanResult
} from '../../../../../shared/workspace/ports/workspace-ports'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { LocalPortSection } from './local-port-section'
import { LocalPortDetailsDialog } from './local-port-details-dialog'
import {
  PortsPanelEmptyState,
  PortsPanelRefreshHeader,
  PortsPanelUnavailableNotice
} from './ports-panel-chrome'

const HOST_SCOPED_PORT_SCAN_INTERVAL_MS = 30_000

function hostScopedPortHostKey(host: HostScopedPortHost): string {
  return JSON.stringify([host.route.target, host.executionHostId, host.worktreeId])
}

/** Scan/stop SSH ports through their owner; opening URLs here would reach the client instead of that host. */
export function HostScopedPortsPanel({
  host,
  isVisible
}: {
  /** Must keep its identity while the host is unchanged; each new identity starts a scan. */
  host: HostScopedPortHost
  isVisible: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const hostKey = hostScopedPortHostKey(host)
  // Key scan results so a late response cannot appear under a newly selected host.
  const [scanned, setScanned] = useState<{ key: string; scan: WorkspacePortHostScanResult } | null>(
    null
  )
  const [refreshing, setRefreshing] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [detailsPort, setDetailsPort] = useState<WorkspacePort | null>(null)
  const scan = scanned?.key === hostKey ? scanned.scan : null

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const next = await scanWorkspacePortsOnExecutionHost(host)
      setScanned({ key: hostKey, scan: next })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setScanned({
        key: hostKey,
        scan: {
          executionHostId: host.executionHostId,
          platform: 'unknown',
          scannedAt: Date.now(),
          ports: [],
          unavailableReason:
            message ||
            translate(
              'auto.components.right.sidebar.PortsPanel.740aca88ab',
              'Workspace port scan failed.'
            )
        }
      })
    } finally {
      setRefreshing(false)
    }
  }, [host, hostKey])

  useEffect(() => {
    if (!isVisible) {
      return
    }
    return installWindowVisibilityInterval({
      run: () => void refresh(),
      slowWhileUnfocused: true,
      intervalMs: HOST_SCOPED_PORT_SCAN_INTERVAL_MS
    })
  }, [isVisible, refresh])

  const handleStopPort = useCallback(
    async (port: WorkspacePort) => {
      if (!scan || !port.pid) {
        return
      }
      const result = await killWorkspacePortOnExecutionHost(host, {
        scannedHostId: scan.executionHostId,
        pid: port.pid,
        port: port.port
      }).catch((error: unknown) => ({
        ok: false as const,
        reason: error instanceof Error ? error.message : String(error)
      }))
      if (!result.ok) {
        toast.error(result.reason)
        return
      }
      toast.success(
        translate(
          'auto.components.right.sidebar.PortsPanel.97b562d21d',
          'Stopped process on :{{value0}}',
          { value0: port.port }
        )
      )
      void refresh()
    },
    [host, refresh, scan]
  )

  const ports = useMemo(() => scan?.ports ?? [], [scan])
  const parsedHost = parseExecutionHostId(host.executionHostId)
  const hostLabel = parsedHost?.kind === 'ssh' ? parsedHost.targetId : host.executionHostId

  return (
    <div className="flex flex-col h-full overflow-y-auto scrollbar-sleek">
      <PortsPanelRefreshHeader refreshing={refreshing} onRefresh={() => void refresh()} />

      {scan?.unavailableReason ? (
        <PortsPanelUnavailableNotice targetLabel={hostLabel} reason={scan.unavailableReason} />
      ) : scan && ports.length === 0 ? (
        <PortsPanelEmptyState
          message={t('auto.components.right.sidebar.PortsPanel.38b16cfbef', 'No ports detected')}
        />
      ) : (
        <LocalPortSection
          id="detected"
          title={t('auto.components.right.sidebar.PortsPanel.36b1b2984a', 'Detected')}
          ports={ports}
          emptyText={
            scan
              ? undefined
              : t('auto.components.right.sidebar.PortsPanel.0d63d94db3', 'Scanning...')
          }
          collapsed={collapsed}
          onToggle={() => setCollapsed((value) => !value)}
          onStopPort={(port) => void handleStopPort(port)}
          onShowDetails={setDetailsPort}
        />
      )}

      <LocalPortDetailsDialog port={detailsPort} onClose={() => setDetailsPort(null)} />
    </div>
  )
}

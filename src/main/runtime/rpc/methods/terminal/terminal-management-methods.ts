import { runProcess } from '@mio/process-host'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { getLocalPtyProvider } from '../../../../ipc/pty/provider/registry'
import {
  getDaemonProvider,
  listLiveDaemonSessionsWithProtocol
} from '../../../../daemon/providers/lifecycle/daemon-provider-state'
import { getCurrentDaemonAdapter } from '../../../../daemon/providers/lifecycle/daemon-provider-routing'
import { DegradedDaemonPtyProvider } from '../../../../daemon/providers/routing/degraded-daemon-pty-provider'
import {
  TerminalDaemonKillOneParams,
  TerminalKillFencedParams
} from '../../../../../shared/rpc-contract/terminal/terminal-management-params'
import { parseRemoteRuntimePtyId } from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { DaemonAsyncIoStatus } from '../../../../../shared/terminal/daemon/daemon-async-io-health'
import type { PtyManagementFolderAccessResetResult } from '../../../../../shared/desktop-api/api/terminal/pty-management-api'

export const TERMINAL_MANAGEMENT_METHODS = [
  workspaceMethod('terminal.killFenced', TerminalKillFencedParams, async (params, { runtime }) => {
    const provider = getLocalPtyProvider()
    if (!provider.killFenced) {
      return { outcome: 'refused' as const, reason: 'unsupported' as const }
    }
    const parsed = parseRemoteRuntimePtyId(params.id)
    const rawId = parsed?.handle ?? params.id
    const resolved = await runtime
      .listTerminals(undefined, undefined, { handles: [rawId], includeVisualLayouts: false })
      .then((res) => res.terminals[0]?.ptyId ?? rawId)
      .catch(() => rawId)
    return provider.killFenced({
      ...params,
      id: resolved
    })
  }),
  workspaceMethod('terminal.asyncIoHealth', null, async (): Promise<DaemonAsyncIoStatus> => {
    const daemon = getDaemonProvider()
    if (!daemon || daemon instanceof DegradedDaemonPtyProvider) {
      return { state: 'unsupported' }
    }
    return getCurrentDaemonAdapter(daemon).getAsyncIoHealth()
  }),
  workspaceMethod('terminal.managementListSessions', null, async () => {
    const daemon = getDaemonProvider()
    const sessions = (await listLiveDaemonSessionsWithProtocol()) ?? []
    return {
      sessions,
      degraded: daemon instanceof DegradedDaemonPtyProvider
    }
  }),
  hostAdminMethod('terminal.managementKillOne', TerminalDaemonKillOneParams, async (params) => {
    const daemon = getDaemonProvider()
    if (!daemon) {
      return { success: false }
    }
    try {
      await daemon.shutdown(params.sessionId, { immediate: true })
      return { success: true }
    } catch {
      return { success: false }
    }
  }),
  hostAdminMethod(
    'terminal.resetFolderAccess',
    null,
    async (): Promise<PtyManagementFolderAccessResetResult> => {
      if (process.platform !== 'darwin') {
        return { outcome: 'unsupported' }
      }
      const bundleId = process.env.MIO_MACOS_BUNDLE_ID?.trim()
      if (!bundleId) {
        return { outcome: 'unsupported' }
      }
      try {
        for (const service of [
          'SystemPolicyDesktopFolder',
          'SystemPolicyDocumentsFolder',
          'SystemPolicyDownloadsFolder'
        ]) {
          await runProcess({
            program: '/usr/bin/tccutil',
            args: ['reset', service, bundleId],
            timeoutMs: 10_000
          })
        }
        return { outcome: 'probed', mismatch: null }
      } catch {
        return { outcome: 'reset_failed' }
      }
    }
  )
]

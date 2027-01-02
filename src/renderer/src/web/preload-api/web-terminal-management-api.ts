import type {
  PtyManagementApi,
  PtyManagementFolderAccessResetResult,
  PtyManagementSession,
  PtyManagementSeveredDaemon,
  PtyManagementSeveredDaemonRestartResult
} from '../../../../shared/desktop-api/api/terminal/pty-management-api'
import type { DaemonAsyncIoStatus } from '../../../../shared/terminal/daemon/daemon-async-io-health'
import { callRuntimeResult } from '../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../runtime/client/web-runtime-session'

export function createRuntimePtyManagementApi(): PtyManagementApi {
  return {
    asyncIoHealth: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<DaemonAsyncIoStatus>('terminal.asyncIoHealth').catch(() => ({
            state: 'unverifiable' as const
          }))
        : Promise.resolve({ state: 'unsupported' as const }),
    listSessions: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<{ sessions: PtyManagementSession[]; degraded: boolean }>(
            'terminal.managementListSessions'
          ).catch(() => ({ sessions: [], degraded: false }))
        : Promise.resolve({ sessions: [], degraded: false }),
    killAll: async () => {
      if (!requireActiveEnvironmentOrNull()) {
        return { killedCount: 0, remainingCount: 0, killedSessionIds: [] }
      }
      const listed = await callRuntimeResult<{
        sessions: PtyManagementSession[]
        degraded: boolean
      }>('terminal.managementListSessions').catch(() => ({ sessions: [], degraded: false }))
      const killedSessionIds: string[] = []
      for (const session of listed.sessions) {
        const res = await callRuntimeResult<{ success: boolean }>('terminal.managementKillOne', {
          sessionId: session.sessionId
        }).catch(() => ({ success: false }))
        if (res.success) {
          killedSessionIds.push(session.sessionId)
        }
      }
      return {
        killedCount: killedSessionIds.length,
        remainingCount: Math.max(0, listed.sessions.length - killedSessionIds.length),
        killedSessionIds
      }
    },
    killOne: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<{ success: boolean }>('terminal.managementKillOne', args).catch(() => ({
            success: false
          }))
        : Promise.resolve({ success: false }),
    restart: () => Promise.resolve({ success: false }),
    macTccAttribution: () =>
      Promise.resolve({ health: 'unknown' as const, folderAccessMismatch: null }),
    resetFolderAccess: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<PtyManagementFolderAccessResetResult>(
            'terminal.resetFolderAccess'
          ).catch(() => ({ outcome: 'unsupported' as const }))
        : Promise.resolve({ outcome: 'unsupported' as const }),
    severedDaemon: () =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<{ severed: PtyManagementSeveredDaemon | null }>(
            'terminalDaemon.severedStatus'
          )
            .then((result) => ({ severed: result.severed ?? null }))
            .catch(() => ({ severed: null }))
        : Promise.resolve({ severed: null }),
    restartSeveredDaemon: (expected) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<PtyManagementSeveredDaemonRestartResult>(
            'terminalDaemon.restartSevered',
            expected
          ).catch(() => ({ status: 'refused' as const, reason: 'unverifiable' as const }))
        : Promise.resolve({ status: 'refused' as const, reason: 'not-severed' as const })
  }
}

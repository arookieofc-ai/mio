import { TerminalLimitUpdateParams } from '../../../../../shared/rpc-contract/terminal/terminal-limit-params'
import { TerminalDaemonRestartSeveredParams } from '../../../../../shared/rpc-contract/terminal/terminal-daemon-params'
import {
  readSeveredDaemonStatus,
  restartSeveredDaemon
} from '../../../../daemon/providers/lifecycle/daemon-host-image-state'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'

export const TERMINAL_DAEMON_METHODS = [
  workspaceMethod('terminalDaemon.limit', null, async (_params, { runtime }) =>
    runtime.terminalLimit()
  ),
  hostAdminMethod(
    'terminalDaemon.setLimit',
    TerminalLimitUpdateParams,
    async (params, { runtime }) => runtime.terminalLimit(params)
  ),
  // Why `daemon` is additive: older CLIs read only `severed`.
  workspaceMethod('terminalDaemon.severedStatus', null, async () => ({
    severed: await readSeveredDaemonStatus(),
    // Import the probe lazily to avoid loading daemon providers with the RPC table.
    daemon: await (
      await import('../../../../daemon/health/daemon-liveness-report')
    ).readTerminalDaemonLiveness()
  })),
  hostAdminMethod('terminalDaemon.restart', null, async () => {
    // Import lazily to avoid loading daemon lifecycle providers with the RPC table.
    const { restartDaemon } =
      await import('../../../../daemon/providers/lifecycle/daemon-provider-restart')
    return restartDaemon()
  }),
  hostAdminMethod(
    'terminalDaemon.restartSevered',
    TerminalDaemonRestartSeveredParams,
    async (params) => restartSeveredDaemon(params)
  )
]

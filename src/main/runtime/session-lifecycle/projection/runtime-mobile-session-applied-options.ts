import type { RuntimeMobileSessionTerminalTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { RuntimeMobileSessionProjectionHost } from './runtime-mobile-session-projection-contract'

export function runtimeMobileSessionAppliedSessionOptions(
  pty: RuntimePtyWorktreeRecord | null,
  host: RuntimeMobileSessionProjectionHost
): Pick<RuntimeMobileSessionTerminalTab, 'appliedSessionOptions'> {
  const values = pty ? host.getUntypedLaunchSessionOptions(pty) : undefined
  return values ? { appliedSessionOptions: { ...values } } : {}
}

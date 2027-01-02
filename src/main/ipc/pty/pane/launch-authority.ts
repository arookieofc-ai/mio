import type { DaemonLaunchNote } from '../../../daemon/protocol/daemon-launch-note-protocol'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isPtyIncarnationId } from '../../../../shared/terminal/pty/lifecycle/pty-incarnation'

/** A reattach's binding: its host's launch note, none when the host keeps no notes (an older daemon, SSH). */
export function reattachLaunchBinding(result: {
  isReattach?: boolean
  launchNote?: DaemonLaunchNote | null
}): { reattach?: { launchNote?: DaemonLaunchNote | null } } {
  if (!result.isReattach) {
    return {}
  }
  return { reattach: result.launchNote !== undefined ? { launchNote: result.launchNote } : {} }
}

export function admitProviderReattachLaunchIdentity(args: {
  isReattach?: boolean
  launchAgent?: unknown
  incarnationId?: unknown
}): { incarnationId: string; launchAgent: TuiAgent } | null {
  if (
    !args.isReattach ||
    !isTuiAgent(args.launchAgent) ||
    !isPtyIncarnationId(args.incarnationId)
  ) {
    return null
  }
  return { incarnationId: args.incarnationId, launchAgent: args.launchAgent }
}

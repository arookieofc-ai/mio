import { workspaceMethod } from '../method-by-permission'
import { toPairedMemoryReply } from '../../../../memory/memory-snapshot-paired-reply'

export const DIAGNOSTICS_METHODS = [
  workspaceMethod('diagnostics.memory', null, async (_params, { runtime, caller }) => {
    // Paired machines get terminals only, as before; chat detail stays on this machine for now.
    const snapshot = await runtime.getMemorySnapshot()
    return caller?.kind === 'local-cli' || caller?.kind === 'desktop'
      ? snapshot
      : toPairedMemoryReply(snapshot)
  })
]

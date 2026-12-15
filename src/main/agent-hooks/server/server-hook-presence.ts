import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import type { IncomingAgentHookEvent } from './server-types'
import { previewHookPresence } from '../../../shared/agent-hook-listener/presence/agent-hook-presence-transition'
import {
  needsHookRootEvidence,
  readHookProcessVerdict
} from '../../../shared/agent-hook-listener/presence/agent-hook-owner-presence'

export function previewServerHookPresence(
  state: HookListenerState,
  incoming: IncomingAgentHookEvent,
  fromHook: boolean,
  retireBinding: boolean
): ReturnType<typeof previewHookPresence<IncomingAgentHookEvent>> {
  const recordedRow = state.lastStatusByPaneKey.get(incoming.paneKey)
  const sender = incoming.agentPresence?.process
  return previewHookPresence(
    incoming,
    recordedRow,
    fromHook,
    retireBinding,
    // A relay's owner is root proof only with the binding this link issued for the pane; its
    // PID is never probed here. Without it the baseline never displaces a record.
    incoming.connectionId
      ? incoming.rooted && needsHookRootEvidence(recordedRow, sender)
        ? 'root'
        : undefined
      : readHookProcessVerdict(state, recordedRow, {
          paneKey: incoming.paneKey,
          process: sender
        })
  )
}

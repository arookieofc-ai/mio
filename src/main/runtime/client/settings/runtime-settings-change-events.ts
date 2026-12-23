import { isDeepStrictEqual } from 'node:util'
import type { RuntimeClientEvent } from '../../../../shared/remote-runtime/session-graph/runtime-client-events'
import { managedAgentHookEvents } from '../../../agent-hooks/installation/managed-agent-hook-status-report'
import type { RuntimeStore } from '../../construction/runtime-store-contract'

let announceHookChange: (() => void) | undefined

/** Tells clients which top-level settings changed, so a phone re-reads only what it shows. */
export function publishSettingsChanges(
  store: Pick<RuntimeStore, 'getSettings' | 'onSettingsChanged'> | null,
  emit: (event: RuntimeClientEvent) => void
): void {
  // The process-wide hook monitor must only forward to the current runtime.
  if (announceHookChange) {
    managedAgentHookEvents.off('changed', announceHookChange)
  }
  announceHookChange = () => emit({ type: 'agentHooksChanged' })
  managedAgentHookEvents.on('changed', announceHookChange)
  if (!store?.getSettings || !store.onSettingsChanged) {
    return
  }
  let previous = new Map<string, unknown>(Object.entries(store.getSettings()))
  store.onSettingsChanged((updates, settings) => {
    const next = new Map<string, unknown>(Object.entries(settings))
    // A writer may resend a value it did not change, as an equal but new object.
    const keys = Object.keys(updates).filter(
      (key) => !isDeepStrictEqual(previous.get(key), next.get(key))
    )
    previous = next
    if (keys.length > 0) {
      emit({ type: 'settingsChanged', keys })
    }
  })
}

import type { RuntimeClientEvent } from '../../../../../../../shared/remote-runtime/session-graph/runtime-client-events'

type HostSleepStateEvent = Pick<
  Extract<RuntimeClientEvent, { type: 'worktreeTerminalSleepState' }>,
  'phase' | 'terminalHandles'
>

const MAX_SLEPT_TERMINALS = 4_096
// Cleared on wake or cancel so liveness reads never confuse a woken reused handle.
const currentlySlept = new Set<string>()

const keyOf = (environmentId: string, handle: string): string => `${environmentId}\0${handle}`

/** Track which host terminals the host currently holds asleep. */
export function applyHostSleptTerminals(environmentId: string, event: HostSleepStateEvent): void {
  for (const handle of event.terminalHandles) {
    const key = keyOf(environmentId, handle)
    if (event.phase === 'committed') {
      currentlySlept.delete(key)
      currentlySlept.add(key)
    } else if (event.phase === 'cancelled' || event.phase === 'woken') {
      currentlySlept.delete(key)
    }
  }
  while (currentlySlept.size > MAX_SLEPT_TERMINALS) {
    currentlySlept.delete(currentlySlept.values().next().value!)
  }
}

/** Whether the host currently holds this terminal asleep (cleared on wake or cancel). */
export function isHostTerminalCurrentlySlept(environmentId: string, handle: string): boolean {
  return currentlySlept.has(keyOf(environmentId, handle))
}

export function resetHostSleptTerminalsForTests(): void {
  currentlySlept.clear()
}

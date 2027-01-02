import { createVoidListenerSubscription } from '../../../../src/shared/events/listener-set'

type ConnectionRevivalReason = 'app-resume' | 'network-change'

const listeners = new Set<(reason: ConnectionRevivalReason) => void>()

export const subscribeConnectionRevival = createVoidListenerSubscription(listeners)

export function publishConnectionRevival(reason: ConnectionRevivalReason): void {
  for (const listener of listeners) {
    listener(reason)
  }
}

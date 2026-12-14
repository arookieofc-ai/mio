import type { DaemonPtyAdapter } from '../adapter/daemon-pty-adapter'
import type { DaemonPtyAdapterSubscriptionFanout } from './daemon-pty-adapter-subscription-fanout'
import type { DaemonSessionOwnerResolver } from './daemon-session-owner-resolution'

/** Detach legacy adapters whose retirement already completed, including from a handed-off router. */
export function dropRetiredLegacyAdapters(args: {
  legacy: DaemonPtyAdapter[]
  subscriptions: DaemonPtyAdapterSubscriptionFanout
  ownerResolver: Pick<DaemonSessionOwnerResolver<DaemonPtyAdapter>, 'dropProvider'>
}): void {
  for (const adapter of args.legacy.slice()) {
    if (adapter.hasRetiredForIdle?.() !== true) {
      continue
    }
    const index = args.legacy.indexOf(adapter)
    if (index !== -1) {
      args.legacy.splice(index, 1)
    }
    args.subscriptions.dropAdapter(adapter)
    args.ownerResolver.dropProvider(adapter)
    void Promise.resolve()
      .then(() => adapter.disconnectOnly())
      .catch(() => undefined)
  }
}

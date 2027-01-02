import type * as events from '../../shared/telemetry/telemetry-event-classification'
import type { Store } from '../persistence/loading-store/store'
import type { ConsentState } from './consent'
import { telemetryEventSampleRate } from './event-sampling'

// The release verifier reads this flag and checks both injected constants.
const TELEMETRY_ENABLED = true

// Require both CI-injected official build identity and write key; contributor builds fail closed. Vitest bypasses defines and uses globalThis fallbacks.
const BUILD_IDENTITY: 'stable' | 'rc' | null =
  typeof MIO_BUILD_IDENTITY !== 'undefined'
    ? MIO_BUILD_IDENTITY
    : ((globalThis as { MIO_BUILD_IDENTITY?: 'stable' | 'rc' | null }).MIO_BUILD_IDENTITY ?? null)
const WRITE_KEY: string | null =
  typeof MIO_POSTHOG_WRITE_KEY !== 'undefined'
    ? MIO_POSTHOG_WRITE_KEY
    : ((globalThis as { MIO_POSTHOG_WRITE_KEY?: string | null }).MIO_POSTHOG_WRITE_KEY ?? null)
const IS_OFFICIAL_BUILD: boolean =
  (BUILD_IDENTITY === 'stable' || BUILD_IDENTITY === 'rc') &&
  typeof WRITE_KEY === 'string' &&
  WRITE_KEY.length > 0

let storeRef: Store | null = null

export function shouldOptOutSdkAtInit(consent: ConsentState): boolean {
  return consent.effective === 'disabled'
}

export const isTelemetryInitialized = (): boolean => storeRef !== null

// This host has no capture transport. Paired clients receive events via structured-chat-dispatch.
export function isTelemetryEnabled(): boolean {
  return false
}

export function track<N extends events.EventName>(name: N, props: events.EventProps<N>): boolean {
  if (IS_OFFICIAL_BUILD && TELEMETRY_ENABLED) {
    // Sampling reads the persisted chat day once per client, even when capture is unavailable.
    telemetryEventSampleRate(
      name,
      props,
      Date.now(),
      (client) => storeRef?.getSettings().telemetry?.chatMessageSentDays?.[client]
    )
  }
  return false
}

export function _setStoreForTests(store: Store | null): void {
  storeRef = store
}

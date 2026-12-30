import type { AppState } from '../../types'
import type { UsageApi, UsageData } from './usage-provider-slice-contract'
import type { UsageSnapshot, UsageProviderTypes, UsageFailure } from './usage-provider-types'
import {
  mergeUsageFailure,
  readUsageData,
  createUsagePatch,
  emptyUsageReport
} from './usage-provider-slice-state'

/** Every write names the Stats host view it came from, so one host's answer never lands in another's. */
export function createUsageProviderHostWrites<
  T extends UsageProviderTypes<string, string, UsageSnapshot>
>(prefix: string, set: (patch: Partial<AppState>) => void, get: () => AppState) {
  const shownView = (): number => get().statsHostEpoch
  const read = (): UsageData<T> => readUsageData<T>(get(), prefix)
  const update = (view: number, patch: Partial<UsageData<T>>): void => {
    if (view === shownView()) {
      set(createUsagePatch(prefix, patch))
    }
  }
  const updateFailure = (view: number, patch: Partial<UsageFailure>): void => {
    const previous = read().failure
    const failure = mergeUsageFailure(previous, patch)
    if (failure !== previous) {
      update(view, { failure })
    }
  }
  const setScanning = (view: number, isScanning: boolean): void => {
    const state = read().scanState
    // Starting needs tracking on; stopping needs a running scan.
    if (state && (isScanning ? state.enabled : state.isScanning)) {
      update(view, { scanState: { ...state, isScanning } })
    }
  }
  type Query = Pick<T, 'scope' | 'range'>
  let overviewQuery: Query | undefined
  const selection = (): Query => overviewQuery ?? read()
  // Overview filters locally across all days. Keep each provider tab's own query intact.
  const observe = (api: UsageApi<T>, query: Query | undefined, onReconnect: () => void) => {
    const view = shownView()
    overviewQuery = query
    const unsubscribe = api.onConnectionChanged?.((connected, detail) => {
      if (view !== shownView()) {
        return
      }
      if (detail?.initial || detail?.unavailable) {
        updateFailure(view, { terminal: detail.unavailable === true })
      } else if (connected) {
        updateFailure(view, { terminal: false })
        onReconnect()
      } else {
        setScanning(view, false)
      }
    })
    return () => {
      if (overviewQuery === query) {
        overviewQuery = undefined
      }
      unsubscribe?.()
    }
  }
  const selectQuery = (patch?: Partial<Query>): void => {
    const current = read()
    const { summary } = current
    const { scope, range } = overviewQuery ?? { ...current, ...patch }
    if (summary && (summary.scope !== scope || summary.range !== range)) {
      update(shownView(), { ...patch, ...emptyUsageReport() })
    } else if (patch) {
      update(shownView(), patch)
    }
  }
  return {
    observe,
    selection,
    selectQuery,
    shownView,
    read,
    update,
    updateFailure,
    stopLoading: (view: number) => setScanning(view, false),
    markLoading: (view: number) => setScanning(view, true)
  }
}

import {
  refreshRuntimeEnvironmentCatalog,
  setRuntimeEnvironmentCatalogSource
} from '@/runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { useAppStore } from '../../../store/index'

export function registerRuntimeCatalogChanges(
  unsubs: (() => void)[],
  isStopped: () => boolean
): void {
  setRuntimeEnvironmentCatalogSource({
    list: () => window.api.runtimeEnvironments.list(),
    publish: (environments) => useAppStore.getState().setRuntimeEnvironments(environments)
  })
  unsubs.push(() => setRuntimeEnvironmentCatalogSource(null))
  // `mio environment add/rm` edits the registry without any renderer request (#25251).
  const stopCatalogChanged = window.api.runtimeEnvironments?.onCatalogChanged?.(() => {
    // A newly added host has no status, so it is never subscribed until probed (#55586).
    void refreshRuntimeEnvironmentCatalog().then(
      () => isStopped() || useAppStore.getState().probeUnprobedRuntimeEnvironments()
    )
  })
  if (stopCatalogChanged) {
    unsubs.push(stopCatalogChanged)
  }
}

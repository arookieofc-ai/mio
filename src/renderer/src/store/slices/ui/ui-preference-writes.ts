import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import type { UISlice, UISliceSet } from './ui-slice-contract'

type PreferencePatch = {
  [K in keyof UISlice & keyof PersistedUIState]?: UISlice[K] & PersistedUIState[K]
}

// Store publication can synchronously trigger more writes. Keep the original order and separate payloads.
export function setThenPersist(set: UISliceSet, patch: PreferencePatch): void {
  set({ ...patch })
  window.api.ui.set(patch).catch(console.error)
}

export function persistThenSet(set: UISliceSet, patch: PreferencePatch): void {
  window.api.ui.set({ ...patch }).catch(console.error)
  set(patch)
}

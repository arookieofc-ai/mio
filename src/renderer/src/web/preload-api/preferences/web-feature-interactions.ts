import { mapWithConcurrencyUntilFailure } from '../../../../../shared/concurrency/map-with-concurrency'
import type { FeatureInteractionId } from '../../../../../shared/feature-education/interactions/feature-interaction-catalog'
import {
  incrementFeatureInteraction,
  normalizeFeatureInteractions
} from '../../../../../shared/feature-education/interactions/feature-interactions'
import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import type { PairedUiState } from '../../../../../shared/remote-runtime/pairing/pairing-local-ui-fields'
import { unwrapRuntimeRpcResult } from '../../../runtime/rpc/calls/runtime-rpc-result'
import { callRuntimeEnvelope } from '../../runtime/client/web-runtime-calls'
import { isActivePairing, requireActiveEnvironment } from '../../runtime/client/web-runtime-session'
import { UI_STORAGE_KEY, writeJson } from '../web-storage'
import { mergeWebUIState } from './web-ui-state'

export async function recordWebFeatureInteraction(
  id: FeatureInteractionId,
  count: number,
  current: PersistedUIState,
  publish: (host: PairedUiState) => PersistedUIState
): Promise<PersistedUIState> {
  let latest = mergeWebUIState(current, {
    featureInteractions: incrementFeatureInteraction(
      normalizeFeatureInteractions(current.featureInteractions),
      id,
      count
    )
  })
  writeJson(UI_STORAGE_KEY, latest)
  try {
    const environment = requireActiveEnvironment()
    const send = (params: FeatureInteractionId | { id: FeatureInteractionId; count: number }) =>
      callRuntimeEnvelope<{ ui: PairedUiState }>('ui.recordFeatureInteraction', params, 15_000)
    const response = await send(count === 1 ? id : { id, count })
    if (!isActivePairing(environment)) {
      return latest
    }
    if (response.ok) {
      return publish(response.result.ui)
    }
    if (count > 1 && response.error.code === 'invalid_argument') {
      await mapWithConcurrencyUntilFailure(Array.from({ length: count }), 4, async () => {
        if (!isActivePairing(environment)) {
          return
        }
        const single = unwrapRuntimeRpcResult(await send(id))
        if (isActivePairing(environment)) {
          latest = publish(single.ui)
        }
      })
    }
  } catch {
    return latest
  }
  return latest
}

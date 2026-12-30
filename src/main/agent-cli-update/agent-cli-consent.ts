import { managesUpdates } from '../../shared/mio-profiles/mio-cloud-team-policy'
import {
  agentCliUpdateSettingsForMode,
  isAgentCliAutoUpdateByDefault
} from '../../shared/updater/agent-cli-update-mode'
import {
  captureAgentCliPolicy,
  getActiveAgentCliPolicy,
  getActivePolicyRefreshState,
  getActiveTeamCapabilities
} from '../mio-profiles/cloud-auth/active-team-capabilities'
import { profileStateWriterFailureOutcome } from '../persistence/profile-state/writer/profile-state-writer-errors'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { supportsAgentCliAutoUpdate } from '../runtime/host-runtime-capabilities'

type Store = Pick<
  RuntimeStore,
  'getSettings' | 'verifyPersistedRevision' | 'updateSettingsAndFlush'
>
type Fence = ReturnType<typeof captureAgentCliPolicy>
type ConsentStore = Pick<Store, 'getSettings'>
const generations = new WeakMap<ConsentStore, number>()
const uncertain = new WeakMap<ConsentStore, string>()
const writes = new WeakMap<ConsentStore, Promise<void>>()

export function consentWrite(store: ConsentStore) {
  return uncertain.has(store) || writes.get(store)
}

export function allowed(fence: Fence): boolean {
  const policy = getActiveAgentCliPolicy()
  return (
    fence === captureAgentCliPolicy() &&
    supportsAgentCliAutoUpdate() &&
    getActivePolicyRefreshState() !== 'member' &&
    (policy === 'auto' ||
      (policy === 'member' && !managesUpdates(getActiveTeamCapabilities()?.teamPolicy)))
  )
}

async function reconcile(store: Store) {
  const prior = uncertain.get(store)
  if (prior === undefined || writes.has(store)) {
    return
  }
  const verified = (async () => {
    if (typeof store.verifyPersistedRevision !== 'function') {
      throw new Error('Profile revision unavailable')
    }
    await store.verifyPersistedRevision()
  })()
  writes.set(store, verified)
  try {
    await verified
    if (consentKeys(store) === prior) {
      uncertain.delete(store)
      generations.set(store, (generations.get(store) ?? 0) + 1)
    }
  } catch {
    // Retry on the next explicit read or edit, never from automatic admission.
  } finally {
    writes.delete(store)
  }
}
function consentKeys(store: Store): string {
  const settings = store.getSettings()
  return JSON.stringify([settings.agentCliUpdateMode, settings.checkAgentCliUpdates])
}

/** Saves the default-on card's answer only while no other choice or team policy has replaced it. */
export async function answerAgentCliAutoUpdateCard(
  store: Store,
  mode: 'auto' | 'remind'
): Promise<{ saved: boolean }> {
  const fence = captureAgentCliPolicy()
  const generation = generations.get(store) ?? 0
  const prior = consentKeys(store)
  const refused = () =>
    fence !== captureAgentCliPolicy() ||
    getActiveAgentCliPolicy() !== 'member' ||
    (mode === 'auto' && !allowed(fence)) ||
    generation !== (generations.get(store) ?? 0) ||
    !isAgentCliAutoUpdateByDefault(store.getSettings())
  if (refused()) {
    return { saved: false }
  }
  if (uncertain.has(store)) {
    await reconcile(store)
  }
  if (refused() || consentWrite(store) || !store.updateSettingsAndFlush) {
    return { saved: false }
  }
  const settled = Promise.withResolvers<void>()
  writes.set(store, settled.promise)
  let durableRefused = false
  let priorAtWrite: string | undefined
  try {
    await store.updateSettingsAndFlush(
      { ...agentCliUpdateSettingsForMode(mode) },
      {
        notifyListeners: true,
        shouldUpdate: (current) => {
          if (refused() || !isAgentCliAutoUpdateByDefault(current)) {
            durableRefused = true
            return false
          }
          priorAtWrite = JSON.stringify([current.agentCliUpdateMode, current.checkAgentCliUpdates])
          return true
        }
      }
    )
    if (durableRefused) {
      return { saved: false }
    }
    generations.set(store, generation + 1)
    return { saved: true }
  } catch (error) {
    const priorKey = priorAtWrite ?? prior
    if (profileStateWriterFailureOutcome(error) === 'indeterminate') {
      uncertain.set(store, priorKey)
    } else if (priorAtWrite !== undefined && consentKeys(store) !== priorAtWrite) {
      uncertain.set(store, priorAtWrite)
    }
    if (refused()) {
      return { saved: false }
    }
    throw error
  } finally {
    writes.delete(store)
    settled.resolve()
  }
}

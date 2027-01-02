import type { RuntimeStore } from '../construction/runtime-store-contract'
import type { RuntimeMobileSpeechCatalog } from './runtime-mobile-speech-catalog'
import type { RuntimeMobileDictationController } from './runtime-mobile-dictation-controller'
import { ensureSpeechServiceFactories } from '../../speech/speech-runtime-service'

export type LazyMobileSpeechOwners = {
  loadMobileSpeech(): Promise<RuntimeMobileSpeechCatalog>
  loadMobileDictation(): Promise<RuntimeMobileDictationController>
  getLoadedMobileDictation(): RuntimeMobileDictationController | null
}

function createLazySpeechOwner<T>(create: () => Promise<T>): {
  load(): Promise<T>
  getLoaded(): T | null
} {
  let instance: T | null = null
  let pending: Promise<T> | null = null
  return {
    load(): Promise<T> {
      if (instance) {
        return Promise.resolve(instance)
      }
      pending ??= ensureSpeechServiceFactories()
        .then(create)
        .then((created) => {
          instance = created
          return created
        })
        .catch((error: unknown) => {
          pending = null
          throw error
        })
      return pending
    },
    getLoaded: () => instance
  }
}

export function createLazyMobileSpeechOwners(
  getStore: () => RuntimeStore | null
): LazyMobileSpeechOwners {
  const speech = createLazySpeechOwner(() =>
    import('./runtime-mobile-speech-catalog').then(
      ({ RuntimeMobileSpeechCatalog }) => new RuntimeMobileSpeechCatalog(getStore)
    )
  )
  const dictation = createLazySpeechOwner(() =>
    import('./runtime-mobile-dictation-controller').then(
      ({ RuntimeMobileDictationController }) => new RuntimeMobileDictationController(getStore)
    )
  )
  return {
    loadMobileSpeech: speech.load,
    loadMobileDictation: dictation.load,
    getLoadedMobileDictation: dictation.getLoaded
  }
}

import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import {
  findKeybindingConflicts,
  formatKeybindingList
} from '../../../../../shared/keybindings/formatting'
import {
  getKeybindingPlatform,
  isKeybindingActionId,
  getLegacySearchBindings
} from '../../../../../shared/keybindings/definitions'
import {
  getKeybindingResetBindings,
  resolveKeybindingOverrides
} from '../../../../../shared/keybindings/profile-defaults'
import { normalizeKeybindingArrayForAction } from '../../../../../shared/keybindings/normalization'
import type {
  KeybindingActionId,
  KeybindingFileDiagnostic,
  KeybindingFileSnapshot,
  KeybindingOverrides,
  KeybindingPlatform
} from '../../../../../shared/keybindings/types'
import {
  isJsonObject,
  normalizeStoredWebOverrides,
  normalizeWebPlatformOverrides,
  removeConflictingWebOverrides
} from './web-keybinding-normalization'
import type { WebKeybindingDocument } from './web-keybinding-normalization'
import {
  ensureTauriKeybindingFile,
  readTauriKeybindingSnapshot,
  writeTauriKeybindingAction
} from './tauri-keybindings-file'
import {
  GITHUB_CACHE_STORAGE_KEY,
  KEYBINDINGS_STORAGE_KEY,
  ONBOARDING_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  UI_STORAGE_KEY,
  getBrowserPlatform,
  readJson,
  writeJson
} from '../web-storage'
import { invokeNative, isTauriNativeHost } from '../../tauri-native-host'

export type WebKeybindingsApi = NonNullable<PreloadApi['keybindings']>

export const webKeybindingListeners = new Set<(snapshot: KeybindingFileSnapshot) => void>()

const SEARCH_DEFAULTS_STORAGE_KEY = 'mio.web.searchKeybindingSeed.v1'
const NON_MAC_SEARCH_DEFAULTS_STORAGE_KEY = 'mio.web.nonMacSearchKeybindingSeed.v1'
let legacySearchDefaults = false

function migrateWebSearchKeybindings(): void {
  const storageKey =
    getWebKeybindingPlatform() === 'darwin'
      ? SEARCH_DEFAULTS_STORAGE_KEY
      : NON_MAC_SEARCH_DEFAULTS_STORAGE_KEY
  const cohort = window.localStorage.getItem(storageKey)
  if (cohort === 'done' || cohort === 'legacy') {
    legacySearchDefaults = cohort === 'legacy'
    return
  }
  legacySearchDefaults = [
    SEARCH_DEFAULTS_STORAGE_KEY,
    SETTINGS_STORAGE_KEY,
    KEYBINDINGS_STORAGE_KEY,
    UI_STORAGE_KEY,
    SESSION_STORAGE_KEY,
    ONBOARDING_STORAGE_KEY,
    GITHUB_CACHE_STORAGE_KEY
  ].some((key) => window.localStorage.getItem(key) !== null)
  window.localStorage.setItem(storageKey, legacySearchDefaults ? 'legacy' : 'done')
}

function getWebDefaultOverrides(): KeybindingOverrides {
  return legacySearchDefaults ? getLegacySearchBindings(getWebKeybindingPlatform()) : {}
}

export function createEmptyWebKeybindingDocument(): WebKeybindingDocument {
  return {
    version: 1,
    keybindings: {},
    platforms: { darwin: {}, linux: {}, win32: {} }
  }
}

export function getWebKeybindingPlatform(): KeybindingPlatform {
  return getKeybindingPlatform(getBrowserPlatform())
}

export function readWebKeybindingDocument(): WebKeybindingDocument {
  const document = readJson(KEYBINDINGS_STORAGE_KEY, createEmptyWebKeybindingDocument())
  return {
    version: 1,
    keybindings: isJsonObject(document.keybindings)
      ? (document.keybindings as KeybindingOverrides)
      : {},
    platforms: isJsonObject(document.platforms)
      ? (document.platforms as Partial<Record<KeybindingPlatform, KeybindingOverrides>>)
      : {}
  }
}

function buildKeybindingSnapshotFromRaw(options: {
  path: string
  exists: boolean
  rawKeybindings: unknown
  rawPlatforms: unknown
  initialDiagnostics?: KeybindingFileDiagnostic[]
}): KeybindingFileSnapshot {
  const platform = getWebKeybindingPlatform()
  const diagnostics: KeybindingFileDiagnostic[] = [...(options.initialDiagnostics ?? [])]
  const commonOverrides = normalizeStoredWebOverrides(
    options.rawKeybindings,
    'keybindings',
    diagnostics
  )
  const platformOverrides = normalizeWebPlatformOverrides(options.rawPlatforms, diagnostics)
  const overrides = removeConflictingWebOverrides(
    platform,
    resolveKeybindingOverrides(
      platform,
      { ...commonOverrides, ...platformOverrides[platform] },
      getWebDefaultOverrides()
    ),
    diagnostics
  )
  return {
    path: options.path,
    platform,
    exists: options.exists,
    overrides,
    defaultOverrides: getWebDefaultOverrides(),
    commonOverrides,
    platformOverrides,
    diagnostics
  }
}

function buildUpdatedKeybindingDocument(
  currentSnapshot: KeybindingFileSnapshot,
  actionId: KeybindingActionId,
  bindings: string[] | null
): WebKeybindingDocument {
  if (!isKeybindingActionId(actionId)) {
    throw new Error(`Unknown keybinding action "${String(actionId)}".`)
  }
  const platform = currentSnapshot.platform
  const normalizedBindings =
    bindings === null
      ? getKeybindingResetBindings(actionId, platform, currentSnapshot.commonOverrides)
      : normalizeKeybindingArrayForAction(actionId, bindings)
  if (normalizedBindings !== null && !Array.isArray(normalizedBindings)) {
    throw new Error(normalizedBindings.ok ? 'Unable to parse shortcut.' : normalizedBindings.error)
  }

  const candidateOverrides = {
    ...currentSnapshot.commonOverrides,
    ...currentSnapshot.platformOverrides[platform]
  }
  if (normalizedBindings === null) {
    const common = currentSnapshot.commonOverrides[actionId]
    if (common) {
      candidateOverrides[actionId] = common
    } else {
      delete candidateOverrides[actionId]
    }
  } else {
    candidateOverrides[actionId] = normalizedBindings
  }
  const blockingConflict = findKeybindingConflicts(
    platform,
    resolveKeybindingOverrides(platform, candidateOverrides, getWebDefaultOverrides()),
    { includeMainProcessInterception: true }
  ).find((conflict) => conflict.actionIds.includes(actionId))
  if (blockingConflict) {
    throw new Error(
      `${formatKeybindingList([blockingConflict.binding], platform)} conflicts with another shortcut.`
    )
  }

  const activePlatform: KeybindingOverrides = { ...currentSnapshot.platformOverrides[platform] }
  if (normalizedBindings === null) {
    delete activePlatform[actionId]
  } else {
    activePlatform[actionId] = normalizedBindings
  }

  return {
    version: 1,
    keybindings: currentSnapshot.commonOverrides,
    platforms: {
      ...currentSnapshot.platformOverrides,
      darwin: currentSnapshot.platformOverrides.darwin ?? {},
      linux: currentSnapshot.platformOverrides.linux ?? {},
      win32: currentSnapshot.platformOverrides.win32 ?? {},
      [platform]: activePlatform
    }
  }
}

export function getWebKeybindingSnapshot(): KeybindingFileSnapshot {
  const document = readWebKeybindingDocument()
  return buildKeybindingSnapshotFromRaw({
    path: 'Browser local storage',
    exists: window.localStorage.getItem(KEYBINDINGS_STORAGE_KEY) !== null,
    rawKeybindings: document.keybindings,
    rawPlatforms: document.platforms
  })
}

export function writeWebKeybindingAction(
  actionId: KeybindingActionId,
  bindings: string[] | null
): KeybindingFileSnapshot {
  const nextDocument = buildUpdatedKeybindingDocument(
    getWebKeybindingSnapshot(),
    actionId,
    bindings
  )
  writeJson(KEYBINDINGS_STORAGE_KEY, nextDocument)
  const snapshot = getWebKeybindingSnapshot()
  notifyWebKeybindingListeners(snapshot)
  return snapshot
}

export function notifyWebKeybindingListeners(snapshot: KeybindingFileSnapshot): void {
  for (const listener of webKeybindingListeners) {
    listener(snapshot)
  }
}

export function createWebKeybindingsApi(): WebKeybindingsApi {
  try {
    migrateWebSearchKeybindings()
  } catch (error) {
    console.error('Failed to seed legacy search keybindings:', error)
  }
  if (isTauriNativeHost()) {
    const readNative = () =>
      readTauriKeybindingSnapshot(buildKeybindingSnapshotFromRaw).catch(() =>
        getWebKeybindingSnapshot()
      )
    const ensureNative = () =>
      ensureTauriKeybindingFile(
        buildKeybindingSnapshotFromRaw,
        createEmptyWebKeybindingDocument
      ).catch(() => getWebKeybindingSnapshot())
    return {
      get: readNative,
      ensureFile: ensureNative,
      setAction: async ({ actionId, bindings }) =>
        writeTauriKeybindingAction(actionId, bindings, {
          buildSnapshot: buildKeybindingSnapshotFromRaw,
          buildUpdatedDocument: buildUpdatedKeybindingDocument,
          notifyListeners: notifyWebKeybindingListeners
        }),
      reload: async () => {
        const snapshot = await readNative()
        notifyWebKeybindingListeners(snapshot)
        return snapshot
      },
      openFile: async () => {
        const snapshot = await ensureNative()
        await invokeNative('mio_open_path', { path: snapshot.path }).catch(() => {})
        return snapshot
      },
      revealFile: async () => {
        const snapshot = await ensureNative()
        await window.api?.shell?.openInFileManager?.(snapshot.path, 'local').catch(() => {})
        return snapshot
      },
      onChanged: (callback) => {
        webKeybindingListeners.add(callback)
        return () => {
          webKeybindingListeners.delete(callback)
        }
      }
    }
  }
  return {
    get: () => Promise.resolve(getWebKeybindingSnapshot()),
    ensureFile: () => Promise.resolve(getWebKeybindingSnapshot()),
    setAction: async ({ actionId, bindings }) => writeWebKeybindingAction(actionId, bindings),
    reload: () => {
      const snapshot = getWebKeybindingSnapshot()
      notifyWebKeybindingListeners(snapshot)
      return Promise.resolve(snapshot)
    },
    openFile: () => Promise.resolve(getWebKeybindingSnapshot()),
    revealFile: () => Promise.resolve(getWebKeybindingSnapshot()),
    onChanged: (callback) => {
      webKeybindingListeners.add(callback)
      const onStorage = (event: StorageEvent): void => {
        if (event.key === KEYBINDINGS_STORAGE_KEY) {
          callback(getWebKeybindingSnapshot())
        }
      }
      window.addEventListener('storage', onStorage)
      return () => {
        webKeybindingListeners.delete(callback)
        window.removeEventListener('storage', onStorage)
      }
    }
  }
}

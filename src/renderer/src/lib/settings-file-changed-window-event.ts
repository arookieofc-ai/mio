import type { SettingsFileStatus } from '../../../shared/settings/settings-file/settings-file-types'

const settingsFileChanged = 'mio:settings-file-changed'

export function emitSettingsFileChangedWindowEvent(status: SettingsFileStatus): void {
  window.dispatchEvent(new CustomEvent(settingsFileChanged, { detail: { status } }))
}

export function onSettingsFileChanged(listener: (status: SettingsFileStatus) => void): () => void {
  const handle = (event: Event): void => {
    const status = event instanceof CustomEvent ? event.detail?.status : undefined
    if (status && typeof status === 'object') {
      listener(status as SettingsFileStatus)
    }
  }
  window.addEventListener(settingsFileChanged, handle)
  return () => window.removeEventListener(settingsFileChanged, handle)
}

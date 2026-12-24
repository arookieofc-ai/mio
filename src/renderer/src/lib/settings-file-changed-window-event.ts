import type { SettingsFileStatus } from '../../../shared/settings/settings-file/settings-file-types'

const settingsFileChanged = 'mio:settings-file-changed'

class SettingsFileChangedEvent extends CustomEvent<{ status: SettingsFileStatus }> {}

export function emitSettingsFileChangedWindowEvent(status: SettingsFileStatus): void {
  window.dispatchEvent(new SettingsFileChangedEvent(settingsFileChanged, { detail: { status } }))
}

export function onSettingsFileChanged(listener: (status: SettingsFileStatus) => void): () => void {
  const handle = (event: Event): void => {
    if (event instanceof SettingsFileChangedEvent) {
      listener(event.detail.status)
    }
  }
  window.addEventListener(settingsFileChanged, handle)
  return () => window.removeEventListener(settingsFileChanged, handle)
}

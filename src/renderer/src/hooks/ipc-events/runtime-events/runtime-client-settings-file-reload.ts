import { onSettingsFileChanged } from '@/lib/settings-file-changed-window-event'
import { useAppStore } from '@/store/index'

/** A settings.json edit or save result changes this desktop's settings; reload while Settings is closed. */
export function registerSettingsFileReload(unsubs: (() => void)[]): void {
  unsubs.push(
    onSettingsFileChanged(() => {
      void useAppStore.getState().fetchSettings({ deferOwnerWorktreeVisibilityDefaults: true })
    })
  )
}

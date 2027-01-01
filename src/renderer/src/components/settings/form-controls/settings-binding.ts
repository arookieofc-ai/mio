import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export type SettingsBinding<Result extends void | Promise<void> = void> = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => Result
}

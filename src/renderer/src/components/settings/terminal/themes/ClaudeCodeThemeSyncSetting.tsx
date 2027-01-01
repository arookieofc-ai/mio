import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { getClaudeCodeThemeSyncSearchEntry } from './terminal-theme-search'

export function ClaudeCodeThemeSyncSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const [entry] = getClaudeCodeThemeSyncSearchEntry()
  return (
    <SearchableSwitch
      {...entry}
      checked={settings.claudeCodeThemeSync}
      onChange={() => updateSettings({ claudeCodeThemeSync: !settings.claudeCodeThemeSync })}
    />
  )
}

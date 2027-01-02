import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type React from 'react'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { getStatusBarMemoryEntry } from './appearance-status-bar-memory-search'
import { isStatusBarMemoryShown } from '../../../../../shared/diagnostics/status-bar-memory-settings'

export function StatusBarMemorySetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const entry = getStatusBarMemoryEntry()
  const checked = isStatusBarMemoryShown(settings)
  return (
    <SearchableSwitch
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
      checked={checked}
      onChange={() => updateSettings({ showStatusBarMemory: !checked })}
    />
  )
}

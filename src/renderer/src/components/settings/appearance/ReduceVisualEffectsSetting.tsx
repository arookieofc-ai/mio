import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SettingsSearchEntry } from '../search/settings-search'
import { useTranslate } from '@/i18n/use-translate'

export function ReduceVisualEffectsSetting({
  entry,
  enabled,
  updateSettings
}: {
  entry: SettingsSearchEntry | undefined
  enabled: boolean
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const title = t('settings.appearance.reduceVisualEffects.08c854149e', 'Reduce visual effects')
  return (
    <SearchableSwitch
      title={title}
      description={entry?.description}
      keywords={entry?.keywords ?? ['blur', 'transparency']}
      checked={enabled}
      onChange={() => updateSettings({ reduceVisualEffects: !enabled })}
    />
  )
}

import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'

type BrowserLocalhostWorktreeLabelsSettingProps = {
  settings: Pick<GlobalSettings, 'localhostWorktreeLabelsEnabled'>
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

export function BrowserLocalhostWorktreeLabelsSetting({
  settings,
  updateSettings
}: BrowserLocalhostWorktreeLabelsSettingProps): React.JSX.Element {
  const t = useTranslate()
  const title = t(
    'auto.components.settings.BrowserLocalhostWorktreeLabelsSetting.1af20fbf51',
    'Localhost worktree labels'
  )
  const description = t(
    'auto.components.settings.BrowserLocalhostWorktreeLabelsSetting.1db3c8b983',
    'Open workspace ports as worktree-specific Mio localhost URLs so browser tabs are easier to tell apart.'
  )

  return (
    <SearchableSwitch
      title={title}
      description={description}
      keywords={['browser', 'localhost', 'ports', 'worktree', 'tabs', 'favicon', 'labels']}
      checked={settings.localhostWorktreeLabelsEnabled === true}
      onChange={() =>
        updateSettings({
          localhostWorktreeLabelsEnabled: settings.localhostWorktreeLabelsEnabled !== true
        })
      }
    />
  )
}

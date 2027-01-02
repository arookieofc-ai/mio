import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { AdvancedNetworkSettingsSection } from './network/AdvancedNetworkSettingsSection'
import { getAdvancedSearchEntry } from './advanced-search'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { matchesSettingsSearch } from '../search/settings-search'
import { useAppStore } from '../../../store/index'
import { MioUninstallSection } from './uninstall/MioUninstallSection'

export function AdvancedPane({ settings, updateSettings }: SettingsBinding): React.JSX.Element {
  const t = useTranslate()
  const searchQuery = useAppStore((s) => s.settingsSearchQuery)

  return (
    <div className="space-y-8">
      <SettingsGroup
        title={t('auto.components.settings.AdvancedPane.network', 'Network')}
        description={t(
          'auto.components.settings.AdvancedPane.networkDescription',
          'App-level network routing for proxies and corporate environments.'
        )}
      >
        <AdvancedNetworkSettingsSection settings={settings} updateSettings={updateSettings} />
      </SettingsGroup>

      {/* Hidden, not unmounted, so filtering mid-run keeps the run's progress. */}
      <SettingsGroup
        id="advanced-uninstall"
        title={t('settings.uninstall.groupTitle', 'Uninstall')}
        className={
          matchesSettingsSearch(searchQuery, [getAdvancedSearchEntry().uninstall])
            ? undefined
            : 'hidden'
        }
      >
        <MioUninstallSection />
      </SettingsGroup>
    </div>
  )
}

import { CalendarClock } from 'lucide-react'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsUsageGuide } from '../section-layout/SettingsUsageGuide'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'

export function AutomationsSettingsPane({
  settings,
  updateSettings
}: SettingsBinding<Promise<void>>): React.JSX.Element {
  const t = useTranslate()
  const openAutomationsPage = useAppStore((state) => state.openAutomationsPage)

  return (
    <div className="space-y-8">
      <SettingsGroup>
        <SettingsSwitchRow
          label={t('auto.components.settings.automations.d92f253d2d', 'Show automations button')}
          description={t(
            'auto.components.settings.automations.showButtonDescription',
            'Show the Automations shortcut in the sidebar.'
          )}
          checked={settings.showAutomationsButton !== false}
          onChange={() =>
            void updateSettings({
              showAutomationsButton: settings.showAutomationsButton === false
            })
          }
        />
      </SettingsGroup>
      <SettingsUsageGuide
        title={t('auto.components.settings.automations.howItWorksTitle', 'How Automations work')}
        description={t(
          'auto.components.settings.automations.howItWorksDescription',
          'Schedule agent work once, then let Mio create each run and keep its results together.'
        )}
        steps={[
          {
            key: 'define',
            title: t('auto.components.settings.automations.defineStepTitle', 'Describe the work'),
            description: t(
              'auto.components.settings.automations.defineStepDescription',
              'Choose a project, agent, prompt, and schedule.'
            )
          },
          {
            key: 'run',
            title: t('auto.components.settings.automations.runStepTitle', 'Mio starts each run'),
            description: t(
              'auto.components.settings.automations.runStepDescription',
              'The selected agent gets a fresh workspace when the schedule is due.'
            )
          },
          {
            key: 'review',
            title: t('auto.components.settings.automations.reviewStepTitle', 'Review the results'),
            description: t(
              'auto.components.settings.automations.reviewStepDescription',
              'Inspect recent runs and continue the work whenever you need to.'
            )
          }
        ]}
        action={{
          title: t('auto.components.settings.automations.9cb6e73d53', 'Open automations'),
          description: t(
            'auto.components.settings.automations.openAutomationsDescription',
            'Create schedules and inspect recent runs.'
          ),
          icon: CalendarClock,
          onClick: openAutomationsPage
        }}
      />
    </div>
  )
}

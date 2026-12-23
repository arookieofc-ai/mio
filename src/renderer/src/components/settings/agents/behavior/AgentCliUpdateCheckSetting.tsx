import { useState } from 'react'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  getMioCloudTeamCapabilities,
  managesUpdates
} from '../../../../../../shared/mio-profiles/mio-cloud-team-policy'
import {
  agentCliPolicy,
  agentCliUpdateSettingsForMode,
  effectiveAgentCliUpdateMode,
  type AgentCliUpdateMode
} from '../../../../../../shared/updater/agent-cli-update-mode'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { SettingsRow, SettingsSegmentedControl } from '../../form-controls/SettingsFormControls'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import {
  getAgentCliUpdateCheckDescription,
  getAgentCliUpdateCheckSearchKeywords,
  getAgentCliUpdateCheckTitle
} from './agent-cli-update-check-copy'

type AgentCliUpdateCheckSettingProps = {
  settings: GlobalSettings
}

export function AgentCliUpdateCheckSetting({
  settings
}: AgentCliUpdateCheckSettingProps): React.JSX.Element {
  const t = useTranslate()
  const [saving, setSaving] = useState(false)
  const paired = isPairedWebClientWindow()
  const policy = useAppStore((s) => agentCliPolicy(s.mioProfileAuthStatus))
  const veto = useAppStore((s) =>
    managesUpdates(getMioCloudTeamCapabilities(s.mioProfileAuthStatus)?.teamPolicy)
  )
  const locked = policy !== 'member'
  const mode = effectiveAgentCliUpdateMode(settings, policy)
  const title = getAgentCliUpdateCheckTitle(t)
  const description = locked ? (
    <span className="inline-flex items-center gap-1">
      <Lock aria-hidden className="size-3" />
      {policy === 'pending'
        ? t('agentCliUpdate.waiting', 'Waiting for team policy')
        : t('agentCliUpdate.managed', 'Managed by your team')}
    </span>
  ) : veto ? (
    t('agentCliUpdate.policy', 'Your team manages updates')
  ) : mode === 'off' ? (
    t('agentCliUpdate.offHelp', 'Mio won’t check for CLI updates')
  ) : mode === 'auto' && !paired ? (
    t('agentCliUpdate.automaticHelp', 'Update supported CLIs between sessions')
  ) : (
    t('agentCliUpdate.remindHelp', 'Show update reminders')
  )
  const labels: Record<AgentCliUpdateMode, string> = {
    off: t('settings.automaticUpdates.modeOff', 'Off'),
    remind: t('agentCliUpdate.remind', 'Update reminder'),
    auto: t('agentCliUpdate.auto', 'Auto-update')
  }
  const modes: AgentCliUpdateMode[] =
    paired && !locked ? ['off', 'remind'] : ['off', 'remind', 'auto']

  async function select(next: AgentCliUpdateMode): Promise<void> {
    if (
      locked ||
      saving ||
      agentCliPolicy(useAppStore.getState().mioProfileAuthStatus) !== 'member'
    ) {
      return
    }
    setSaving(true)
    try {
      await useAppStore.getState().updateSettingsOrThrow(agentCliUpdateSettingsForMode(next))
    } catch {
      toast.error(t('settings.automaticUpdates.saveFailed', 'Could not save automatic updates.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SearchableSetting
      className="@container"
      title={title}
      description={getAgentCliUpdateCheckDescription(t)}
      keywords={getAgentCliUpdateCheckSearchKeywords(t)}
    >
      <SettingsRow
        className="@max-sm:[&>div:last-child]:w-full @max-sm:[&_[role=radiogroup]]:w-full @max-sm:[&_[role=radio]]:w-full"
        label={title}
        description={description}
        control={
          <SettingsSegmentedControl<AgentCliUpdateMode>
            size="sm"
            wrap
            ariaLabel={title}
            value={paired && !locked && mode === 'auto' ? 'remind' : mode}
            onChange={(next) => void select(next)}
            options={modes.map((value) => ({
              value,
              label: labels[value],
              disabled: locked || saving || (value === 'auto' && veto)
            }))}
          />
        }
      />
    </SearchableSetting>
  )
}

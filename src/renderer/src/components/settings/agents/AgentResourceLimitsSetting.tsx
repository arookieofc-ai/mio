import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT,
  MAX_AGENT_RESOURCE_LIMIT_PERCENT,
  MIN_AGENT_RESOURCE_LIMIT_PERCENT
} from '../../../../../shared/agent-launch/agent-resource-limits'
import { NumberField } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { useTranslate } from '@/i18n/use-translate'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'

type AgentResourceLimitsSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  hostScope: SettingsHostScope
}

export function AgentResourceLimitsSetting({
  settings,
  updateSettings,
  hostScope
}: AgentResourceLimitsSettingProps): React.JSX.Element | null {
  const t = useTranslate()
  if (hostScope.target.kind !== 'local') {
    return null
  }

  const cpuPercent = settings.agentCpuLimitPercent ?? DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT
  const memoryPercent = settings.agentMemoryLimitPercent ?? DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT

  return (
    <SettingsGroup
      id="agent-resource-limits"
      title={t('settings.agents.resourceLimitsTitle', 'Agent resource limits')}
      description={t(
        'settings.agents.resourceLimitsDescription',
        'Set the host-wide CPU and memory budgets for newly launched agents on Windows and Linux.'
      )}
    >
      <NumberField
        label={t('settings.agents.cpuLimitLabel', 'CPU limit')}
        description={t(
          'settings.agents.cpuLimitDescription',
          'Maximum share of the host CPU available to the agent process group.'
        )}
        value={cpuPercent}
        defaultValue={DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT}
        min={MIN_AGENT_RESOURCE_LIMIT_PERCENT}
        max={MAX_AGENT_RESOURCE_LIMIT_PERCENT}
        integer
        suffix="%"
        onChange={(value) => void updateSettings({ agentCpuLimitPercent: value })}
      />
      <NumberField
        label={t('settings.agents.memoryLimitLabel', 'Memory limit')}
        description={t(
          'settings.agents.memoryLimitDescription',
          'Maximum share of the host physical memory available to the agent process group.'
        )}
        value={memoryPercent}
        defaultValue={DEFAULT_AGENT_RESOURCE_LIMIT_PERCENT}
        min={MIN_AGENT_RESOURCE_LIMIT_PERCENT}
        max={MAX_AGENT_RESOURCE_LIMIT_PERCENT}
        integer
        suffix="%"
        onChange={(value) => void updateSettings({ agentMemoryLimitPercent: value })}
      />
    </SettingsGroup>
  )
}

import { useId, useState } from 'react'
import { Check, CircleUserRound, Monitor, Server, SquareTerminal } from 'lucide-react'
import { SettingsRow } from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { SshFieldHelp } from './SshFieldHelp'
import type { EditingTarget } from './ssh-target-draft'

export function SshAgentFields({
  form,
  disabled,
  onFormChange
}: {
  form: EditingTarget
  disabled: boolean
  onFormChange: (updater: (prev: EditingTarget) => EditingTarget) => void
}) {
  const t = useTranslate()
  const id = useId()
  const remote = form.agentMode !== 'local'
  const [lastRemoteMode, setLastRemoteMode] = useState<'magpie' | 'remote'>('magpie')
  const heading = t('auto.components.settings.SshTargetForm.agentMode', 'Run Codex on')
  const locations = [
    {
      value: 'ssh',
      title: t('auto.components.settings.SshTargetForm.agentHost', 'SSH host'),
      icon: Server
    },
    {
      value: 'local',
      title: t('auto.components.settings.SshTargetForm.agentLocal', 'This computer'),
      icon: Monitor
    }
  ]

  return (
    <section aria-labelledby={id} className="@container space-y-3">
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <h3 id={id} className="text-base font-semibold">
            {heading}
          </h3>
          <SshFieldHelp label={heading}>
            {t(
              'auto.components.settings.SshTargetForm.agentHelp',
              'Start a new chat after switching where Codex runs. Claude runs on this computer.'
            )}
          </SshFieldHelp>
        </div>
        <RadioGroup
          aria-labelledby={id}
          aria-describedby={`${id}-hint`}
          className="grid-cols-1 @sm:grid-cols-2"
          disabled={disabled}
          value={remote ? 'ssh' : 'local'}
          onValueChange={(location) => {
            if (form.agentMode !== 'local') {
              setLastRemoteMode(form.agentMode)
            }
            const agentMode = location === 'local' ? 'local' : lastRemoteMode
            onFormChange((current) => ({ ...current, agentMode }))
          }}
        >
          {locations.map(({ value, title, icon: Icon }) => (
            <RadioGroupItem
              key={value}
              value={value}
              variant="card"
              className="group min-h-12 min-w-0"
            >
              <span className="flex items-center gap-2.5 px-1 text-settings-heading font-medium">
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 wrap-anywhere">{title}</span>
                <Check
                  aria-hidden="true"
                  className="invisible ml-auto size-4 shrink-0 group-data-[state=checked]:visible"
                />
              </span>
            </RadioGroupItem>
          ))}
        </RadioGroup>
        <p id={`${id}-hint`} className="text-sm leading-relaxed text-muted-foreground">
          {remote
            ? t(
                'auto.components.settings.SshTargetForm.agentRequirements',
                'The host needs Linux or macOS and Codex CLI 0.136.0+.'
              )
            : t(
                'auto.components.settings.SshTargetForm.agentLocalHelp',
                'Codex uses SSH tools to work on the remote host.'
              )}
        </p>
      </div>
      {remote && (
        <SettingsGroup>
          <SettingsRow
            htmlFor={`${id}-account`}
            label={
              <>
                <CircleUserRound
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="leading-5">
                  {t('auto.components.settings.SshTargetForm.agentAccount', 'Model account')}
                </span>
              </>
            }
            control={
              <Select
                disabled={disabled}
                value={form.agentMode}
                onValueChange={(agentMode) => {
                  if (agentMode === 'remote' || agentMode === 'magpie') {
                    onFormChange((current) => ({ ...current, agentMode }))
                  }
                }}
              >
                <SelectTrigger id={`${id}-account`} size="sm" className="w-full min-w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="magpie">
                    {t('auto.components.settings.SshTargetForm.agentMagpie', 'Local Magpie')}
                  </SelectItem>
                  <SelectItem value="remote">
                    {t('auto.components.settings.SshTargetForm.agentRemote', 'SSH host account')}
                  </SelectItem>
                </SelectContent>
              </Select>
            }
          />
          <SettingsRow
            htmlFor={`${id}-bash`}
            label={
              <>
                <SquareTerminal
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="leading-5">
                  {t('auto.components.settings.SshTargetForm.localShell', 'Allow local Bash')}
                </span>
              </>
            }
            description={
              <span id={`${id}-bash-help`} className="block pl-6 text-sm leading-normal">
                {t(
                  'auto.components.settings.SshTargetForm.localShellHelp',
                  'Approve each command before it runs. Output goes to the remote chat.'
                )}
              </span>
            }
            control={
              <Switch
                id={`${id}-bash`}
                aria-describedby={`${id}-bash-help`}
                checked={form.allowLocalShell}
                disabled={disabled}
                onCheckedChange={(allowLocalShell) =>
                  onFormChange((current) => ({ ...current, allowLocalShell }))
                }
              />
            }
          />
        </SettingsGroup>
      )}
    </section>
  )
}

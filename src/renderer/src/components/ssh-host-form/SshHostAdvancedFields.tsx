import { useId } from 'react'
import { ChevronRight } from 'lucide-react'
import { SettingsRow } from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { SshAgentFields } from './SshAgentFields'
import { SshFieldHelp } from './SshFieldHelp'
import type { EditingTarget } from './ssh-target-draft'

function SshSwitchRow({
  label,
  help,
  checked,
  disabled,
  onChange
}: {
  label: string
  help: string
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <SettingsRow
      htmlFor={id}
      label={<span className="leading-5">{label}</span>}
      labelAccessory={<SshFieldHelp label={label}>{help}</SshFieldHelp>}
      className="min-h-12"
      control={<Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />}
    />
  )
}

export function SshHostAdvancedFields({
  open,
  onOpenChange,
  form,
  disabled,
  onFormChange,
  offerProxyConnectionReuse = false,
  offerReconnectOnLaunch = false
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  form: EditingTarget
  disabled: boolean
  onFormChange: (updater: (prev: EditingTarget) => EditingTarget) => void
  /** Only for hosts this Windows desktop dials itself; a paired server runs its own ssh. */
  offerProxyConnectionReuse?: boolean
  /** Only for hosts this desktop restores at launch; a paired server keeps its own hosts. */
  offerReconnectOnLaunch?: boolean
}) {
  const t = useTranslate()
  const id = useId()
  const proxyLabel = t('auto.components.settings.SshTargetForm.c7d0e18ecb', 'Proxy Command')
  const jumpLabel = t('auto.components.settings.SshTargetForm.b2ab248ded', 'Jump Host')
  return (
    <div className="col-span-full min-w-0 space-y-3 border-t border-border pt-4">
      <SshAgentFields form={form} disabled={disabled} onFormChange={onFormChange} />
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" className="group w-full justify-start">
            <ChevronRight
              aria-hidden="true"
              className="size-4 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
            />
            {t('auto.components.sidebar.AddRemoteHostDialog.advanced', 'Advanced')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor={`${id}-proxy`}>{proxyLabel}</Label>
                <SshFieldHelp label={proxyLabel}>
                  {t(
                    'auto.components.settings.SshTargetForm.3b01ca44a0',
                    'Optional. Used for tunneling (e.g. Cloudflare Access, ProxyCommand).'
                  )}
                </SshFieldHelp>
              </div>
              <Input
                id={`${id}-proxy`}
                value={form.proxyCommand}
                disabled={disabled}
                onChange={(e) => onFormChange((f) => ({ ...f, proxyCommand: e.target.value }))}
                placeholder={t(
                  'auto.components.settings.SshTargetForm.f42d844544',
                  'e.g. cloudflared access ssh --hostname %h'
                )}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor={`${id}-jump`}>{jumpLabel}</Label>
                <SshFieldHelp label={jumpLabel}>
                  {t(
                    'auto.components.settings.SshTargetForm.feae1d1e69',
                    'Optional. Equivalent to ProxyJump / ssh -J.'
                  )}
                </SshFieldHelp>
              </div>
              <Input
                id={`${id}-jump`}
                value={form.jumpHost}
                disabled={disabled}
                onChange={(e) => onFormChange((f) => ({ ...f, jumpHost: e.target.value }))}
                placeholder={t(
                  'auto.components.settings.SshTargetForm.11bcb4507a',
                  'bastion.example.com'
                )}
              />
            </div>
            <SettingsGroup>
              <SshSwitchRow
                label={t(
                  'auto.components.settings.SshTargetForm.8c922dffba',
                  'Reuse SSH connection for faster setup'
                )}
                help={t(
                  'auto.components.settings.SshTargetForm.53e9aabfc0',
                  'Uses OpenSSH multiplexing when available. Turn off for hosts with custom SSH restrictions.'
                )}
                checked={form.systemSshConnectionReuse}
                disabled={disabled}
                onChange={(systemSshConnectionReuse) =>
                  onFormChange((f) => ({ ...f, systemSshConnectionReuse }))
                }
              />
              {offerProxyConnectionReuse && navigator.userAgent.includes('Windows') && (
                <SshSwitchRow
                  label={t(
                    'auto.components.settings.SshTargetForm.proxyConnectionReuse',
                    'Reuse one proxy connection'
                  )}
                  help={t(
                    'auto.components.settings.SshTargetForm.proxyConnectionReuseHelp',
                    "Faster connects through slow ProxyCommand or ProxyJump hosts. Only enable if your ssh_config doesn't rely on host-specific Match or %h rules."
                  )}
                  checked={form.systemSshProxyConnectionReuse}
                  disabled={disabled || !form.systemSshConnectionReuse}
                  onChange={(systemSshProxyConnectionReuse) =>
                    onFormChange((f) => ({ ...f, systemSshProxyConnectionReuse }))
                  }
                />
              )}
              {offerReconnectOnLaunch && (
                <SshSwitchRow
                  label={t(
                    'auto.components.settings.SshTargetForm.reconnectOnLaunch',
                    'Reconnect on launch'
                  )}
                  help={t(
                    'auto.components.settings.SshTargetForm.reconnectOnLaunchHelp',
                    'When off, Mio leaves this host, and any Mio server reached through it, disconnected at launch until you connect it.'
                  )}
                  checked={form.reconnectOnLaunch}
                  disabled={disabled}
                  onChange={(reconnectOnLaunch) =>
                    onFormChange((f) => ({ ...f, reconnectOnLaunch }))
                  }
                />
              )}
              <SshSwitchRow
                label={t(
                  'auto.components.settings.SshTargetForm.allowRemoteCliControl',
                  'Allow this host to control Mio browser tabs in its workspaces'
                )}
                help={t(
                  'auto.components.settings.SshTargetForm.allowRemoteCliControlHelp',
                  "On by default for new hosts. Agents and mio commands on this host can open, read and use Mio browser tabs on this desktop, only in this host's workspaces and only while it is connected. Tabs it controls show its name. Terminals started on this host by an older Mio also need this on to run mio orchestration commands. It cannot read your files, clipboard or cookies."
                )}
                checked={form.allowRemoteCliControl}
                disabled={disabled}
                onChange={(allowRemoteCliControl) =>
                  onFormChange((f) => ({ ...f, allowRemoteCliControl }))
                }
              />
            </SettingsGroup>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

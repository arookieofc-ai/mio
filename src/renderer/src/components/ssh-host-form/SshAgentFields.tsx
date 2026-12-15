import { useId } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import type { EditingTarget } from './ssh-target-draft'

export function SshAgentFields({
  form,
  disabled,
  onFormChange
}: {
  form: EditingTarget
  disabled: boolean
  onFormChange: (updater: (prev: EditingTarget) => EditingTarget) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <div className="space-y-1.5 pb-3">
      <Label htmlFor={id}>
        {t('auto.components.settings.SshTargetForm.agentMode', 'Run Codex')}
      </Label>
      <Select
        disabled={disabled}
        value={form.agentMode}
        onValueChange={(agentMode) => {
          if (agentMode === 'local' || agentMode === 'remote' || agentMode === 'magpie') {
            onFormChange((current) => ({ ...current, agentMode }))
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="magpie">
            {t(
              'auto.components.settings.SshTargetForm.agentMagpie',
              'On the SSH host with local Magpie'
            )}
          </SelectItem>
          <SelectItem value="remote">
            {t(
              'auto.components.settings.SshTargetForm.agentRemote',
              'On the SSH host with its own account'
            )}
          </SelectItem>
          <SelectItem value="local">
            {t(
              'auto.components.settings.SshTargetForm.agentLocal',
              'On this computer with SSH tools'
            )}
          </SelectItem>
        </SelectContent>
      </Select>
      {form.agentMode !== 'local' && (
        <>
          <p className="text-xs text-muted-foreground">
            {t(
              'auto.components.settings.SshTargetForm.agentHelp',
              'Install Codex CLI 0.136.0 or later on the Linux or macOS host. Start a new chat after switching hosts. Claude runs locally.'
            )}
          </p>
          <div className="flex items-start justify-between gap-4 pt-2 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <Label variant="control" htmlFor={`${id}-bash`}>
                {t(
                  'auto.components.settings.SshTargetForm.localShell',
                  'Allow requests to run local Bash'
                )}
              </Label>
              <p className="text-muted-foreground">
                {t(
                  'auto.components.settings.SshTargetForm.localShellHelp',
                  'Review each command before it runs on this computer. The remote chat receives its output.'
                )}
              </p>
            </div>
            <Switch
              id={`${id}-bash`}
              checked={form.allowLocalShell}
              disabled={disabled}
              onCheckedChange={(allowLocalShell) =>
                onFormChange((current) => ({ ...current, allowLocalShell }))
              }
            />
          </div>
        </>
      )}
    </div>
  )
}

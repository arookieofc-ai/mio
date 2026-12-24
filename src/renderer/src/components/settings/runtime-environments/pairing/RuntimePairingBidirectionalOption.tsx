import { Checkbox } from '../../../ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'

type RuntimePairingBidirectionalOptionProps = {
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}

export function getRuntimePairingIntentOptions(
  t: ReturnType<typeof useTranslate>
): { value: 'another' | 'local' | 'custom'; label: string; description: string }[] {
  return [
    {
      value: 'another',
      label: t(
        'auto.components.settings.RuntimePairingUrlGenerator.anotherDevice',
        'Another device'
      ),
      description: t(
        'auto.components.settings.RuntimePairingUrlGenerator.anotherDeviceHelp',
        'Tailscale, LAN, or another reachable address'
      )
    },
    {
      value: 'local',
      label: t('auto.components.settings.RuntimePairingUrlGenerator.thisComputer', 'This computer'),
      description: t(
        'auto.components.settings.RuntimePairingUrlGenerator.localOnlyHelp',
        'A browser or Mio client on this computer'
      )
    },
    {
      value: 'custom',
      label: t(
        'auto.components.settings.RuntimePairingUrlGenerator.customAddress',
        'Custom address'
      ),
      description: t(
        'auto.components.settings.RuntimePairingUrlGenerator.customAddressHelp',
        'SSH tunnel, reverse proxy, or custom hostname'
      )
    }
  ]
}

export function RuntimePairingBidirectionalOption({
  checked,
  disabled,
  onCheckedChange
}: RuntimePairingBidirectionalOptionProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <label className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/20 p-3 text-sm">
      <Checkbox
        id="runtime-pairing-bidirectional"
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
      <span className="space-y-0.5">
        <span className="block font-medium">
          {t(
            'auto.components.settings.RuntimePairingUrlGenerator.bidirectionalLabel',
            'Allow bidirectional access'
          )}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t(
            'auto.components.settings.RuntimePairingUrlGenerator.bidirectionalHelp',
            'Connect once so both computers can operate each other over one encrypted connection.'
          )}
        </span>
      </span>
    </label>
  )
}

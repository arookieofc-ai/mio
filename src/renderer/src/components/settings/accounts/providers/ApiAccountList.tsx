import { KeyRound } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { SettingsGroupSubsection } from '../../section-layout/SettingsGroup'

export function ApiAccountList({
  children,
  disabled,
  onAdd
}: {
  children: React.JSX.Element[]
  disabled: boolean
  onAdd: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <SettingsGroupSubsection
      title={t('accounts.apiTitle', 'API accounts')}
      action={
        <Button variant="outline" size="xs" onClick={onAdd} disabled={disabled}>
          <KeyRound aria-hidden="true" className="size-3" />
          {t('accounts.openCodeApi.add', 'Add API account')}
        </Button>
      }
    >
      {children.length > 0 && <div className="space-y-2 pb-3">{children}</div>}
    </SettingsGroupSubsection>
  )
}

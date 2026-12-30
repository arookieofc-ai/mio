import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { getHostRuntimeLabel } from '../../../../lib/provider-accounts/account-runtime-label'
import { WSL_DEFAULT_DISTRO_KEY } from '../../../provider-accounts/provider-account-visibility'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { accountDistroKey } from '../../../../../../shared/agent-accounts/runtime-selection'

export function renderAccountsLocationSection(
  model: AccountsPaneSectionModel,
  t: Translate = translate
): React.JSX.Element | null {
  const {
    accountRuntime,
    updateSettingsOrThrow,
    onAccountLocationChange,
    wslAvailable,
    wslCapabilitiesLoading,
    wslDistros,
    wslSupportedPlatform
  } = model
  const updateAccountLocation = async (updates: Partial<GlobalSettings>): Promise<void> => {
    try {
      // Release the chat-scoped view only after the location preference saves.
      await updateSettingsOrThrow(updates)
      onAccountLocationChange?.()
    } catch {
      toast.error(
        t(
          'auto.components.settings.AccountsPane.locationSaveFailed',
          'Account location could not be saved. Try again.'
        )
      )
    }
  }
  if (!wslSupportedPlatform) {
    return null
  }
  const current =
    accountRuntime.runtime === 'host'
      ? 'host'
      : accountRuntime.wslDefault
        ? WSL_DEFAULT_DISTRO_KEY
        : `wsl:${accountRuntime.wslDistro ?? ''}`
  return (
    <div id="accounts-runtime" className="min-w-0 max-w-full">
      <Select
        value={current}
        onValueChange={(value) =>
          void updateAccountLocation(
            value === 'host'
              ? { localAccountRuntime: 'host' }
              : {
                  localAccountRuntime: 'wsl',
                  localAccountWslDistro: value === WSL_DEFAULT_DISTRO_KEY ? null : value.slice(4)
                }
          )
        }
        disabled={wslCapabilitiesLoading}
      >
        <SelectTrigger
          size="sm"
          className="max-w-full"
          aria-label={t('auto.components.settings.AccountsPane.46cf7e7495', 'Account location')}
        >
          <SelectValue placeholder={accountRuntime.label} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="host">{getHostRuntimeLabel(t)}</SelectItem>
          <SelectItem value={WSL_DEFAULT_DISTRO_KEY} disabled={!wslAvailable}>
            {t('auto.components.settings.AccountsPane.2358ac71d2', 'WSL default')}
          </SelectItem>
          {accountRuntime.wslDistro &&
            !wslDistros.some(
              (distro) => accountDistroKey(distro) === accountDistroKey(accountRuntime.wslDistro)
            ) && (
              <SelectItem value={`wsl:${accountRuntime.wslDistro}`} disabled>
                {t('accounts.directory.distro', 'WSL · {{name}}', {
                  name: accountRuntime.wslDistro
                })}
              </SelectItem>
            )}
          {wslDistros.map((distro) => (
            <SelectItem key={distro} value={`wsl:${distro}`} disabled={!wslAvailable}>
              {t('accounts.directory.distro', 'WSL · {{name}}', { name: distro })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

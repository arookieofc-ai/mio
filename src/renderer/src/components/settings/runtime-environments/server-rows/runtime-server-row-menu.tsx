import {
  ArrowLeftRight,
  ArrowUpCircle,
  Info,
  RefreshCw,
  Server,
  ServerOff,
  Star,
  Trash2,
  Waypoints
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  getUpdateCheckClickOptions,
  getUpdateCheckHint
} from '@/app-shell/updates/update-check-click-options'
import type { UpdateCheckOptions } from '../../../../../../shared/updater/update-status-types'
import { DropdownMenuItem, DropdownMenuSeparator } from '../../../ui/dropdown-menu'

type RuntimeServerRowMenuProps = {
  showUpdate: boolean
  showConnect: boolean
  showDisconnect: boolean
  showMakeDefault: boolean
  /** null hides the item; otherwise whether the route is already linked. */
  sshAccessLinked: boolean | null
  /** null hides the item; otherwise whether this computer allows reverse RPCs from this server. */
  reverseAccessEnabled?: boolean | null
  detailsExpanded: boolean
  actionBusy: boolean
  isBusy: boolean
  connectDisabled: boolean
  /** Managed-server lifecycle items, placed between setup and removal. */
  managedItems?: React.ReactNode
  onUpdate: () => void
  onConnect: () => void
  onDisconnect: () => void
  onMakeDefault: () => void
  onCheckForUpdates?: (options: UpdateCheckOptions) => void
  onSshAccess: () => void
  onToggleReverseAccess?: () => void
  onToggleDetails: () => void
  onRemove: () => void
}

export function RuntimeServerRowMenuItems(props: RuntimeServerRowMenuProps): React.JSX.Element {
  const { sshAccessLinked, reverseAccessEnabled = null, actionBusy, onCheckForUpdates } = props
  const t = useTranslate()
  return (
    <>
      {props.showUpdate ? (
        <DropdownMenuItem onSelect={props.onUpdate}>
          <ArrowUpCircle />
          {t('auto.components.settings.serverList.updateMenu', 'Update…')}
        </DropdownMenuItem>
      ) : null}
      {props.showDisconnect ? (
        <DropdownMenuItem disabled={actionBusy} onSelect={props.onDisconnect}>
          <ServerOff />
          {t('auto.components.settings.RuntimeEnvironmentsPane.disconnect', 'Disconnect')}
        </DropdownMenuItem>
      ) : null}
      {props.showConnect ? (
        <DropdownMenuItem disabled={actionBusy || props.connectDisabled} onSelect={props.onConnect}>
          <Server />
          {t('auto.components.settings.RuntimeEnvironmentsPane.connect', 'Connect')}
        </DropdownMenuItem>
      ) : null}
      {props.showMakeDefault ? (
        <DropdownMenuItem disabled={props.isBusy} onSelect={props.onMakeDefault}>
          <Star />
          {t('auto.components.settings.serverList.makeDefault', 'Open new projects here')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      {sshAccessLinked !== null ? (
        <DropdownMenuItem onSelect={props.onSshAccess}>
          <Waypoints />
          {sshAccessLinked
            ? t('auto.components.settings.serverList.sshAccessLinked', 'SSH route…')
            : t('auto.components.settings.serverList.sshAccess', 'Connect through SSH…')}
        </DropdownMenuItem>
      ) : null}
      {reverseAccessEnabled !== null && props.onToggleReverseAccess ? (
        <DropdownMenuItem disabled={actionBusy} onSelect={props.onToggleReverseAccess}>
          <ArrowLeftRight />
          {reverseAccessEnabled
            ? t(
                'auto.components.settings.serverList.disableReverseAccess',
                'Disable reverse access'
              )
            : t('auto.components.settings.serverList.enableReverseAccess', 'Allow reverse access')}
        </DropdownMenuItem>
      ) : null}
      {onCheckForUpdates ? (
        <DropdownMenuItem
          title={getUpdateCheckHint()}
          onClick={(event) => onCheckForUpdates(getUpdateCheckClickOptions(event))}
        >
          <RefreshCw />
          {t('auto.components.settings.serverList.checkForUpdates', 'Check for updates')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem onSelect={props.onToggleDetails}>
        <Info />
        {props.detailsExpanded
          ? t('auto.components.settings.serverList.hideDetails', 'Hide details')
          : t('auto.components.settings.serverList.details', 'Details')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {props.managedItems}
      <DropdownMenuItem variant="destructive" disabled={props.isBusy} onSelect={props.onRemove}>
        <Trash2 />
        {t('auto.components.settings.serverList.remove', 'Remove…')}
      </DropdownMenuItem>
    </>
  )
}

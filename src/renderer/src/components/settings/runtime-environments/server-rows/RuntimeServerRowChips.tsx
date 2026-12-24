import { ServerRowChip } from '../../host-rows/ServerListRow'
import { useTranslate } from '@/i18n/use-translate'

type RuntimeServerRowChipsProps = {
  isActive: boolean
  isReversePeer: boolean
  allowReversePeer: boolean
  showSshTunnel: boolean
}

export function RuntimeServerRowChips({
  isActive,
  isReversePeer,
  allowReversePeer,
  showSshTunnel
}: RuntimeServerRowChipsProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {isActive ? (
        <ServerRowChip>
          {t('auto.components.settings.serverList.defaultChip', 'Default')}
        </ServerRowChip>
      ) : null}
      {isReversePeer ? (
        <ServerRowChip>{t('auto.components.settings.serverList.peerChip', 'Peer')}</ServerRowChip>
      ) : allowReversePeer ? (
        <ServerRowChip>
          {t('auto.components.settings.serverList.bidirectionalChip', 'Bidirectional')}
        </ServerRowChip>
      ) : null}
      {showSshTunnel ? (
        <ServerRowChip>
          {t('auto.components.settings.serverList.sshTunnelChip', 'SSH tunnel')}
        </ServerRowChip>
      ) : null}
    </>
  )
}

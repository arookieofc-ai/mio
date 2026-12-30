// Settings › Mio Account with a server picked: the account that server runs as, and its sign-in.
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostMioAccount, useBotHostMioAccountSettled } from '@/lib/bot-host-mio-account'
import { useHostBots } from '@/lib/bot-catalog'
import { BotHostSignInControl } from '../../../bots/BotConnectorsHostNotice'
import { useBotHostLabel } from '../../../bots/use-bot-host-label'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { MioAccountServerStatus } from '../../../../../../shared/mio-account-server-sign-in'
import { accountStatusCopy, MioAccountHeader } from './MioAccountSettingsPane'

const PROFILE_STATE = {
  'signed-in': 'connected',
  'signed-out': 'local',
  'reconnect-required': 'reconnect-required',
  unconfigured: 'unconfigured'
} as const satisfies Record<MioAccountServerStatus['state'], string>

export function ServerMioAccountPane({
  environmentId
}: {
  environmentId: string
}): React.JSX.Element {
  const t = useTranslate()
  const hostId = toRuntimeExecutionHostId(environmentId)
  const host =
    useBotHostLabel(hostId) ??
    t('components.settings.notifications.server.fallbackHost', 'this server')
  const account = useBotHostMioAccount(hostId)
  const settled = useBotHostMioAccountSettled(hostId)
  // The sign-in page opens in one of the server's bot workspaces, so a server with none signs in there.
  const hasBots = useHostBots(hostId).length > 0
  const cantSave =
    account && account.state !== 'signed-in' && account.storage.kind === 'refused'
      ? account.storage.reason
      : null
  const line = !account
    ? settled
      ? t(
          'components.settings.mioAccount.server.unread',
          'Can’t read {{host}}’s Mio account. Update or reconnect {{host}}.',
          { host }
        )
      : accountStatusCopy(undefined, undefined, t)
    : cantSave !== null
      ? t('bots.host.notice.cantSave', '{{host}} can’t save an Mio sign-in: {{reason}}', {
          host,
          reason: cantSave
        })
      : accountStatusCopy(PROFILE_STATE[account.state], account.email, t)
  const capability = account?.capabilitySummary
  const editionLine =
    capability?.contract === 'v1'
      ? capability.edition === 'enterprise'
        ? t('components.settings.mioAccount.server.enterprise', 'Enterprise edition')
        : t('components.settings.mioAccount.server.core', 'Core edition')
      : null
  const capabilityNotice = capability?.expired
    ? t(
        'components.settings.mioAccount.server.capabilityExpired',
        'The capability contract has expired. Enterprise actions are disabled.'
      )
    : capability && !capability.orgMatches
      ? t(
          'components.settings.mioAccount.server.capabilityOrganizationMismatch',
          'The capability contract belongs to another organization. Actions are disabled.'
        )
      : null
  const canSignIn =
    cantSave === null &&
    (account?.state === 'signed-out' || account?.state === 'reconnect-required')
  return (
    <MioAccountHeader
      name={account?.displayName}
      line={editionLine ? `${line} · ${editionLine}` : line}
    >
      {canSignIn && hasBots ? (
        <BotHostSignInControl
          hostId={hostId}
          host={host}
          bot={null}
          label={
            account.state === 'signed-out'
              ? t('bots.host.signIn.start', 'Sign in on {{host}}', { host })
              : t('bots.host.signIn.again', 'Sign {{host}} in again', { host })
          }
          firstSignIn={account.state === 'signed-out'}
        />
      ) : canSignIn ? (
        <p className="basis-full text-xs text-muted-foreground">
          {t(
            'components.settings.mioAccount.server.signInThere',
            'Run `mio auth login` on {{host}} to sign it in.',
            { host }
          )}
        </p>
      ) : null}
      {capabilityNotice ? (
        <p className="basis-full text-xs text-destructive">{capabilityNotice}</p>
      ) : null}
    </MioAccountHeader>
  )
}

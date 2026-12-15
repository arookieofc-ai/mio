import { ExternalLink, GitPullRequestArrow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  IntegrationCardDetails,
  IntegrationCardShell
} from '../presentation/integration-card-shell'
import {
  usePreflightCardStatuses,
  type ReviewProviderCardProps
} from './source-control-preflight-card-status'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { tokenProviderStatusLabel } from './token-source-control-status'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'
import { ProviderHostScopeControl } from '../../provider-accounts/ProviderHostScopeControl'
import { getIntegrationHostScope } from '../../provider-accounts/provider-account-scope'
import { useScopeServerName } from '../../provider-accounts/use-provider-host-scope'
import { useIntegrationSubordinateRowClass } from '../presentation/integration-card-presentation'

type TokenProvider = 'azureDevOps' | 'gitea'

const TOKEN_PROVIDERS: Record<
  TokenProvider,
  {
    name: string
    optional?: boolean
    docsUrl: string
    setupUrl?: string
    configuredDescription: (t: Translate, subject: string | null) => string
    description: (t: Translate) => string
    unavailable: (t: Translate) => string
    authFailed: (t: Translate) => string
    setup: (t: Translate) => React.ReactNode
  }
> = {
  azureDevOps: {
    name: 'Azure DevOps',
    docsUrl:
      'https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/get-pull-requests',
    setupUrl:
      'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate',
    configuredDescription: (t, subject) =>
      subject
        ? t(
            'auto.components.settings.token.source.control.integration.cards.ea204f5e03',
            '{{value0}} · Pull requests and build statuses',
            { value0: subject }
          )
        : t(
            'auto.components.settings.token.source.control.integration.cards.54636c65d4',
            'Pull requests and build statuses for detected Azure Repos'
          ),
    description: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.0eb50d5593',
        'Pull requests and build statuses via Azure DevOps REST API tokens.'
      ),
    unavailable: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.f3f47dc7de',
        'Azure DevOps status is not available in this runtime yet.'
      ),
    authFailed: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.40f678df73',
        'Azure DevOps credentials are configured but could not authenticate. Check the token, API base URL, and repository permissions, then restart Mio if environment variables changed.'
      ),
    setup: (t) => (
      <>
        {t('auto.components.settings.token.source.control.integration.cards.7bbc9c64f0', 'Set')}{' '}
        <span className="font-mono text-[11px]">
          {t(
            'auto.components.settings.token.source.control.integration.cards.48842720d2',
            'MIO_AZURE_DEVOPS_TOKEN'
          )}
        </span>
        {t(
          'auto.components.settings.token.source.control.integration.cards.087feb92f1',
          ', or set'
        )}{' '}
        <span className="font-mono text-[11px]">
          {t(
            'auto.components.settings.token.source.control.integration.cards.fbfd237f5e',
            'MIO_AZURE_DEVOPS_ACCESS_TOKEN'
          )}
        </span>
        {t('auto.components.settings.token.source.control.integration.cards.b8a10b07c1', '. Set')}{' '}
        <span className="font-mono text-[11px]">
          {t(
            'auto.components.settings.token.source.control.integration.cards.186a6689df',
            'MIO_AZURE_DEVOPS_API_BASE_URL'
          )}
        </span>{' '}
        {t(
          'auto.components.settings.token.source.control.integration.cards.7bd345e3f6',
          'only when Mio cannot derive the API base URL from the git remote.'
        )}
      </>
    )
  },
  gitea: {
    name: 'Gitea',
    optional: true,
    docsUrl: 'https://docs.gitea.com/next/development/api-usage',
    configuredDescription: (t, subject) =>
      subject
        ? t(
            'auto.components.settings.token.source.control.integration.cards.0b5242f8a2',
            '{{value0}} · Pull requests and commit statuses',
            { value0: subject }
          )
        : t(
            'auto.components.settings.token.source.control.integration.cards.52f75876be',
            'Pull requests and commit statuses for detected repositories'
          ),
    description: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.05863d2599',
        'Pull requests and commit statuses via the Gitea REST API.'
      ),
    unavailable: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.0613928cb3',
        'Gitea status is not available in this runtime yet.'
      ),
    authFailed: (t) =>
      t(
        'auto.components.settings.token.source.control.integration.cards.19fb419c12',
        'Gitea credentials are configured but could not authenticate. Check the token, API base URL, and repository permissions, then restart Mio if environment variables changed.'
      ),
    setup: (t) => (
      <>
        {t(
          'auto.components.settings.token.source.control.integration.cards.fcbe0469fd',
          'Public repositories are detected from their git remote. Set'
        )}{' '}
        <span className="font-mono text-[11px]">
          {t(
            'auto.components.settings.token.source.control.integration.cards.6d5c2a3005',
            'MIO_GITEA_TOKEN'
          )}
        </span>{' '}
        {t(
          'auto.components.settings.token.source.control.integration.cards.6da9dfa5de',
          'for private repositories, and set'
        )}{' '}
        <span className="font-mono text-[11px]">
          {t(
            'auto.components.settings.token.source.control.integration.cards.709057ad91',
            'MIO_GITEA_API_BASE_URL'
          )}
        </span>{' '}
        {t(
          'auto.components.settings.token.source.control.integration.cards.60708f23da',
          'only when Mio cannot derive the API URL from the remote.'
        )}
      </>
    )
  }
}

function TokenProviderScope({ hostScope }: { hostScope: SettingsHostScope }): React.JSX.Element {
  const t = useTranslate()
  const serverName = useScopeServerName(hostScope.target)
  const className = useIntegrationSubordinateRowClass('text-xs')
  return (
    <ProviderHostScopeControl
      labelPrefix={t(
        'auto.components.settings.cli.source.control.integration.cards.account_scope_prefix',
        'Account scope'
      )}
      scope={getIntegrationHostScope(hostScope.target, serverName, t)}
      className={className}
      followsHostPicker
    />
  )
}

function TokenSourceControlIntegrationCard({
  provider,
  hostScope,
  pickedPreflight
}: { provider: TokenProvider } & ReviewProviderCardProps): React.JSX.Element {
  const t = useTranslate()
  const { statuses, unavailable, unreachableNote, refresh } = usePreflightCardStatuses(
    provider,
    pickedPreflight
  )
  const config = TOKEN_PROVIDERS[provider]
  const status = unavailable ? 'unavailable' : statuses[`${provider}Status`]
  const configured = status === 'configured'
  const account = statuses[`${provider}Account`]

  return (
    <IntegrationCardShell
      icon={<GitPullRequestArrow className="size-5" />}
      name={config.name}
      description={
        configured
          ? config.configuredDescription(t, account || statuses[`${provider}BaseUrl`])
          : config.description(t)
      }
      checking={status === 'checking'}
      statusTone={configured ? 'connected' : 'attention'}
      statusLabel={tokenProviderStatusLabel(
        { configured, hasAccount: Boolean(account), status, optional: config.optional },
        t
      )}
    >
      {status !== 'checking' && !configured ? (
        <IntegrationCardDetails>
          {hostScope ? <TokenProviderScope hostScope={hostScope} /> : null}
          <p className="text-xs text-muted-foreground">
            {status === 'unavailable'
              ? (unreachableNote ?? config.unavailable(t))
              : status === 'not-configured'
                ? config.setup(t)
                : config.authFailed(t)}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={(event) =>
                openAppHttpLink(
                  status === 'not-configured'
                    ? (config.setupUrl ?? config.docsUrl)
                    : config.docsUrl,
                  { event }
                )
              }
            >
              <ExternalLink className="size-3.5 mr-1.5" />
              {t(
                'auto.components.settings.token.source.control.integration.cards.1a9475dace',
                'Learn more'
              )}
            </Button>
            <Button variant="ghost" size="sm" onClick={refresh}>
              {t(
                'auto.components.settings.token.source.control.integration.cards.793a06e899',
                'Re-check'
              )}
            </Button>
          </div>
        </IntegrationCardDetails>
      ) : status !== 'checking' && configured && hostScope ? (
        <IntegrationCardDetails>
          <TokenProviderScope hostScope={hostScope} />
        </IntegrationCardDetails>
      ) : null}
    </IntegrationCardShell>
  )
}

export function AzureDevOpsIntegrationCard({
  hostScope,
  pickedPreflight
}: ReviewProviderCardProps): React.JSX.Element {
  return (
    <TokenSourceControlIntegrationCard
      provider="azureDevOps"
      hostScope={hostScope}
      pickedPreflight={pickedPreflight}
    />
  )
}

export function GiteaIntegrationCard({
  hostScope,
  pickedPreflight
}: ReviewProviderCardProps): React.JSX.Element {
  return (
    <TokenSourceControlIntegrationCard
      provider="gitea"
      hostScope={hostScope}
      pickedPreflight={pickedPreflight}
    />
  )
}

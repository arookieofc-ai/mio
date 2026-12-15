import { ExternalLink, Github, Gitlab, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { defaultScopeHost } from '@/runtime/hosts/selection/default-creation-host'
import { useAppStore } from '@/store/index'
import {
  IntegrationCardDetails,
  IntegrationCardShell
} from '../presentation/integration-card-shell'
import {
  useIntegrationCommandRowClass,
  useIntegrationSubordinateRowClass
} from '../presentation/integration-card-presentation'
import { ProviderHostScopeControl } from '../../provider-accounts/ProviderHostScopeControl'
import {
  usePreflightCardStatuses,
  type ReviewProviderCardProps
} from './source-control-preflight-card-status'
import { usePreflightHostScope } from './preflight-host-scope'
import type { PreflightStatusHost } from '@/store/slices/preflight/preflight'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'

type CliProvider = 'gh' | 'glab'
type CliIntegration = {
  icon: React.ReactNode
  name: string
  description: (t: Translate) => React.ReactNode
  unavailableMessage: (t: Translate) => string
  installMessage: (t: Translate) => string
  installUrl: string
  installLabel: (t: Translate) => string
  authMessage: (t: Translate) => string
  authCommand: (t: Translate) => string
  authUrl: string
}

const CLI_INTEGRATIONS: Record<CliProvider, CliIntegration> = {
  gh: {
    icon: <Github className="size-5" />,
    name: 'GitHub',
    description: (t) => (
      <>
        {t(
          'auto.components.settings.cli.source.control.integration.cards.b4d900e7f1',
          'Pull requests, issues, and checks via the'
        )}{' '}
        <span className="font-mono text-[11px]">
          {t('auto.components.settings.cli.source.control.integration.cards.6b2cfb52b4', 'gh')}
        </span>{' '}
        {t('auto.components.settings.cli.source.control.integration.cards.a47f71e357', 'CLI.')}
      </>
    ),
    unavailableMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.6f30fc4216',
        'GitHub CLI status is not available in this runtime yet.'
      ),
    installMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.23cb5a0dee',
        'Install the GitHub CLI to enable pull requests, issues, and checks.'
      ),
    installUrl: 'https://cli.github.com',
    installLabel: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.7755c28af5',
        'Install GitHub CLI'
      ),
    authMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.2e44dda68a',
        'The GitHub CLI is installed but not authenticated. Run this command in a terminal:'
      ),
    authCommand: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.8d90249d22',
        'gh auth login'
      ),
    authUrl: 'https://cli.github.com/manual/gh_auth_login'
  },
  glab: {
    icon: <Gitlab className="size-5" />,
    name: 'GitLab',
    description: (t) => (
      <>
        {t(
          'auto.components.settings.cli.source.control.integration.cards.1f2b347bd3',
          'Merge requests, issues, todos, and pipelines via the'
        )}{' '}
        <span className="font-mono text-[11px]">
          {t('auto.components.settings.cli.source.control.integration.cards.2a6b359e75', 'glab')}
        </span>{' '}
        {t('auto.components.settings.cli.source.control.integration.cards.a47f71e357', 'CLI.')}
      </>
    ),
    unavailableMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.faddeb763d',
        'GitLab CLI status is not available in this runtime yet.'
      ),
    installMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.b56fd5676a',
        'Install the GitLab CLI to enable merge requests, issues, and pipelines.'
      ),
    installUrl: 'https://gitlab.com/gitlab-org/cli#installation',
    installLabel: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.54a640af7a',
        'Install GitLab CLI'
      ),
    authMessage: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.4be0616873',
        'The GitLab CLI is installed but not authenticated. Run this command in a terminal:'
      ),
    authCommand: (t) =>
      t(
        'auto.components.settings.cli.source.control.integration.cards.707180d09c',
        'glab auth login'
      ),
    authUrl: 'https://gitlab.com/gitlab-org/cli/-/blob/main/docs/source/auth/login.md'
  }
}

function integrationStatusLabel(
  status: 'connected' | 'unavailable' | 'not-installed' | 'not-authenticated' | 'checking',
  t: Translate = translate
): string {
  switch (status) {
    case 'connected':
      return t(
        'auto.components.settings.cli.source.control.integration.cards.statusConnected',
        'Connected'
      )
    case 'unavailable':
      return t(
        'auto.components.settings.cli.source.control.integration.cards.statusUnavailable',
        'Unavailable'
      )
    case 'not-installed':
      return t(
        'auto.components.settings.cli.source.control.integration.cards.statusNotInstalled',
        'Not installed'
      )
    case 'not-authenticated':
      return t(
        'auto.components.settings.cli.source.control.integration.cards.statusNotAuthenticated',
        'Not authenticated'
      )
    case 'checking':
      return ''
  }
}

function ProviderAccountScopeDetails({
  host,
  hostScope,
  children
}: {
  host: PreflightStatusHost | null
  hostScope?: SettingsHostScope
  children?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  // Why the preflight host: the status badge comes from it, which may be the open workspace's server.
  const accountScope = usePreflightHostScope(
    host,
    defaultScopeHost(settings),
    t(
      'auto.components.settings.cli.source.control.integration.cards.scopeFollowsWorkspace',
      'Checked with the CLI on the host that runs the open workspace.'
    ),
    hostScope
  )
  const subordinateRowClass = useIntegrationSubordinateRowClass('text-xs')

  return (
    <IntegrationCardDetails>
      <ProviderHostScopeControl
        labelPrefix={t(
          'auto.components.settings.cli.source.control.integration.cards.account_scope_prefix',
          'Account scope'
        )}
        scope={accountScope}
        className={subordinateRowClass}
        followsHostPicker={hostScope !== undefined}
      />
      {children}
    </IntegrationCardDetails>
  )
}

function CliIntegrationCard({
  provider,
  hostScope,
  pickedPreflight
}: { provider: CliProvider } & ReviewProviderCardProps): React.JSX.Element {
  const t = useTranslate()
  const config = CLI_INTEGRATIONS[provider]
  const { statuses, unavailable, unreachableNote, host, refresh } = usePreflightCardStatuses(
    provider,
    pickedPreflight
  )
  const status = unavailable
    ? 'unavailable'
    : provider === 'gh'
      ? statuses.ghStatus
      : statuses.glabStatus
  const connected = status === 'connected'
  const commandRowClass = useIntegrationCommandRowClass()
  const recheckLabel = t(
    'auto.components.settings.cli.source.control.integration.cards.d5b3be8ecd',
    'Re-check'
  )
  const recheckButton = (
    <Button variant="ghost" size="sm" onClick={refresh}>
      {recheckLabel}
    </Button>
  )

  return (
    <IntegrationCardShell
      icon={config.icon}
      name={config.name}
      description={config.description(t)}
      checking={status === 'checking'}
      statusTone={connected ? 'connected' : 'attention'}
      statusLabel={integrationStatusLabel(status, t)}
    >
      <ProviderAccountScopeDetails host={host} hostScope={hostScope}>
        {status !== 'checking' && !connected ? (
          status === 'unavailable' ? (
            <>
              <p className="text-xs text-muted-foreground">
                {unreachableNote ?? config.unavailableMessage(t)}
              </p>
              {recheckButton}
            </>
          ) : status === 'not-installed' ? (
            <>
              <p className="text-xs text-muted-foreground">{config.installMessage(t)}</p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(event) => openAppHttpLink(config.installUrl, { event })}
                >
                  <ExternalLink className="size-3.5 mr-1.5" />
                  {config.installLabel(t)}
                </Button>
                {recheckButton}
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">{config.authMessage(t)}</p>
              <div className={commandRowClass}>
                <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
                {config.authCommand(t)}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(event) => openAppHttpLink(config.authUrl, { event })}
                >
                  <ExternalLink className="size-3.5 mr-1.5" />
                  {t(
                    'auto.components.settings.cli.source.control.integration.cards.8cbc39f862',
                    'Learn more'
                  )}
                </Button>
                {recheckButton}
              </div>
            </>
          )
        ) : null}
      </ProviderAccountScopeDetails>
    </IntegrationCardShell>
  )
}

export function GitHubIntegrationCard({
  hostScope,
  pickedPreflight
}: ReviewProviderCardProps): React.JSX.Element {
  return (
    <CliIntegrationCard provider="gh" hostScope={hostScope} pickedPreflight={pickedPreflight} />
  )
}

export function GitLabIntegrationCard({
  hostScope,
  pickedPreflight
}: ReviewProviderCardProps): React.JSX.Element {
  return (
    <CliIntegrationCard provider="glab" hostScope={hostScope} pickedPreflight={pickedPreflight} />
  )
}

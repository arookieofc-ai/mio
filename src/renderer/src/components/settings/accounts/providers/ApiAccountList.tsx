import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { ServiceIcon } from '../AccountServicePicker'
import { serviceName, type ServiceEntry } from '../account-services'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { renderClaudeAccountRow } from '../claude/accounts-pane-claude-account-row'
import { renderCodexAccountRow } from '../codex/accounts-pane-codex-account-row'

export function ApiAccountList({
  provider,
  model,
  entries,
  intlLocale
}: {
  provider: 'codex' | 'claude'
  model: AccountsPaneSectionModel
  entries: ServiceEntry[]
  intlLocale?: string
}): React.JSX.Element {
  const t = useTranslate()
  const ids = new Set(entries.map((entry) => entry.id))
  const rows =
    provider === 'codex'
      ? model.visibleCodexAccounts
          .filter((account) => ids.has(account.id))
          .map((account) => renderCodexAccountRow(account, model, t, intlLocale))
      : model.visibleClaudeAccounts
          .filter((account) => ids.has(account.id))
          .map((account) => renderClaudeAccountRow(account, model, t, intlLocale))
  return (
    <SettingsGroup
      id={`accounts-${provider}`}
      title={
        <span className="flex items-center gap-2">
          <ServiceIcon id={provider} />
          {serviceName(provider)}
        </span>
      }
      description={
        provider === 'codex'
          ? t('accounts.directory.responses', 'OpenAI Responses')
          : t('accounts.directory.messages', 'Anthropic Messages')
      }
    >
      <div className="space-y-2 py-3">
        {rows.length ? (
          rows
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('accounts.directory.noApis', 'No API configurations yet.')}
          </p>
        )}
      </div>
    </SettingsGroup>
  )
}

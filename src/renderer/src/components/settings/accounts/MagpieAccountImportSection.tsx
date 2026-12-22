import { useState } from 'react'
import { Download } from 'lucide-react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { MagpieAccountImportItem } from '../../../../../shared/rpc-contract/accounts/magpie-account-import'
import { Button } from '../../ui/button'
import { LoadingSpinner } from '../../ui/LoadingSpinner'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import {
  importMagpieAccounts,
  type ImportStage,
  type MagpieImportReport
} from './magpie-account-import-client'

const accountNames = new Map([
  ['codex', 'Codex'],
  ['claude', 'Claude'],
  ['opencode', 'OpenCode'],
  ['devin', 'Devin'],
  ['copilot', 'Copilot'],
  ['gemini', 'Gemini']
])

function accountDetail(item: MagpieAccountImportItem, t: Translate): string {
  const source = item.agent.replace(/^plugin:/, '')
  return [
    item.label && source && source !== item.destination && (accountNames.get(source) ?? source),
    item.destination &&
      (item.label || item.destination !== source) &&
      accountNames.get(item.destination),
    item.kind === 'plugin-key' && t('accounts.magpieAccounts.pluginKey', 'Plugin API key')
  ]
    .filter(Boolean)
    .join(' · ')
}

function ImportResults({
  label,
  items
}: {
  label: string
  items: MagpieAccountImportItem[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!items.length) {
    return null
  }
  const statuses = {
    imported: t('accounts.magpieAccounts.imported', 'Imported'),
    skipped: t('accounts.magpieAccounts.skipped', 'Already saved'),
    ignored: t('accounts.magpieAccounts.ignored', 'Incompatible or hidden'),
    failed: t('accounts.magpieAccounts.failed', 'Could not save')
  }
  const signIn = t('accounts.magpieAccounts.needsSignIn', 'Sign in again')
  const imported = items.filter((item) => item.status === 'imported')
  const skipped = items.filter((item) => item.status === 'skipped').length
  const failed = items.filter((item) => item.status === 'failed').length
  const needsSignIn = imported.filter((item) => item.needsSignIn).length
  const summary = [
    imported.length &&
      t('accounts.magpieAccounts.importedCount', '{{total}} imported', { total: imported.length }),
    skipped &&
      t('accounts.magpieAccounts.skippedCount', '{{total}} already saved', { total: skipped }),
    failed && t('accounts.magpieAccounts.failedCount', '{{total}} failed', { total: failed }),
    needsSignIn &&
      t('accounts.magpieAccounts.signInCount', '{{total}} pending sign-in', { total: needsSignIn })
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <SettingsGroupDisclosure label={label} description={summary}>
      {items.map((item) => (
        <div
          key={item.id}
          data-settings-row=""
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2 text-settings-detail"
        >
          <div className="min-w-0 max-w-full wrap-anywhere">
            <span className="font-medium">
              {item.label || accountNames.get(item.agent) || item.agent}
            </span>
            <p className="text-muted-foreground">{accountDetail(item, t)}</p>
          </div>
          <span className={item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
            {statuses[item.status]}
            {item.needsSignIn && item.status === 'imported' && <> · {signIn}</>}
          </span>
        </div>
      ))}
    </SettingsGroupDisclosure>
  )
}

export function MagpieAccountImportSection({
  model,
  onImported
}: {
  model: AccountsPaneSectionModel
  onImported: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const [stage, setStage] = useState<ImportStage | null>(null)
  const [showProgress, setShowProgress] = useState(false)
  const [error, setError] = useState(false)
  const [result, setResult] = useState<MagpieImportReport | null>(null)
  const disabled =
    stage !== null ||
    model.accountRuntimeUnavailable ||
    model.claudeAction !== 'idle' ||
    model.codexAction !== 'idle'

  async function runImport(): Promise<void> {
    if (disabled) {
      return
    }
    setError(false)
    setResult(null)
    const delay = setTimeout(() => {
      if (mounted.current) {
        setShowProgress(true)
      }
    }, 200)
    const report = await importMagpieAccounts(
      model.accountOwner,
      model.accountRuntime,
      () => mounted.current,
      setStage
    ).catch(() => null)
    clearTimeout(delay)
    if (mounted.current) {
      setResult(report)
      setError(report === null)
      setStage(null)
      setShowProgress(false)
      onImported()
    }
  }

  const loginTitle = t('accounts.loginTitle', 'Login accounts')
  const stages = {
    login: loginTitle,
    claude: t('accounts.apiProvider.claudeTitle', 'Claude API accounts'),
    codex: t('accounts.apiProvider.codexTitle', 'Codex API accounts')
  }
  const empty =
    result &&
    !result.failedStages.length &&
    !result.ignored &&
    !result.logins.length &&
    !result.api.length &&
    !result.unclassified.length
  return (
    <SettingsGroup
      title={t('accounts.magpieAccounts.title', 'Import from Magpie')}
      description={
        <span role="status" className="wrap-anywhere">
          {showProgress && stage
            ? t('accounts.magpieAccounts.busy', 'Importing {{source}}…', { source: stages[stage] })
            : t(
                'accounts.magpieAccounts.description',
                'Import login and API accounts from {{host}}. Existing accounts are skipped.',
                { host: model.accountRuntimeSentenceLabel }
              )}
        </span>
      }
      wrapAction
      action={
        <Button size="sm" variant="outline" onClick={() => void runImport()} disabled={disabled}>
          {showProgress ? <LoadingSpinner className="size-4" /> : <Download aria-hidden="true" />}
          {t('accounts.magpieAccounts.action', 'Import all')}
        </Button>
      }
    >
      {error && (
        <p role="alert" className="py-3 text-settings-detail text-destructive">
          {t(
            'accounts.magpieAccounts.error',
            'Could not finish importing Magpie accounts. Check the selected host and try again.'
          )}
        </p>
      )}
      {empty && (
        <p role="status" className="py-3 text-settings-detail text-muted-foreground">
          {t('accounts.magpieAccounts.empty', 'No Magpie accounts found.')}
        </p>
      )}
      {result && !empty && (
        <div aria-live="polite">
          {result.failedStages.length > 0 && (
            <p role="alert" className="py-3 text-settings-detail text-destructive">
              {t(
                'accounts.magpieAccounts.partialError',
                'Could not import {{sources}}. Check the host and try again.',
                {
                  sources: result.failedStages.map((source) => stages[source]).join(' / ')
                }
              )}
            </p>
          )}
          <ImportResults label={loginTitle} items={result.logins} />
          <ImportResults label={t('accounts.apiTitle', 'API accounts')} items={result.api} />
          <ImportResults
            label={t('accounts.magpieAccounts.unknown', 'Unrecognized accounts')}
            items={result.unclassified}
          />
          {result.ignored > 0 && (
            <p data-settings-row="" className="py-3 text-settings-detail text-muted-foreground">
              {t(
                'accounts.magpieAccounts.ignoredCount',
                'Skipped {{total}} hidden or incompatible entries.',
                { total: result.ignored }
              )}
            </p>
          )}
        </div>
      )}
    </SettingsGroup>
  )
}

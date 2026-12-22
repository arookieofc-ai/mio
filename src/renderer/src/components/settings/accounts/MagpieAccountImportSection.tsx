import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type { MagpieAccountImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-account-import'
import type { MagpieApiProviderImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-api-import'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import type { MagpieFullImportResult } from './providers/api-account-editor'

type ImportRow = {
  id: string
  label: string
  destination?: string
  status: 'imported' | 'skipped' | 'failed' | 'ignored'
  needsSignIn?: boolean
}

type ImportCounts = Pick<MagpieAccountImportResult, 'imported' | 'skipped' | 'failed' | 'ignored'>

function countRows(rows: readonly ImportRow[]): ImportCounts {
  return {
    imported: rows.filter((row) => row.status === 'imported').length,
    skipped: rows.filter((row) => row.status === 'skipped').length,
    failed: rows.filter((row) => row.status === 'failed').length,
    ignored: rows.filter((row) => row.status === 'ignored').length
  }
}

function addCounts(...counts: readonly ImportCounts[]): ImportCounts {
  return counts.reduce(
    (total, count) => ({
      imported: total.imported + count.imported,
      skipped: total.skipped + count.skipped,
      failed: total.failed + count.failed,
      ignored: total.ignored + count.ignored
    }),
    { imported: 0, skipped: 0, failed: 0, ignored: 0 }
  )
}

function apiRows(provider: 'claude' | 'codex', result: MagpieApiProviderImportResult): ImportRow[] {
  return result.items.map((item) => ({
    id: `${provider}:${item.id}`,
    label: item.label,
    destination: provider,
    status: item.status
  }))
}

function statusVariant(status: ImportRow['status']): 'default' | 'secondary' | 'destructive' {
  if (status === 'failed') {
    return 'destructive'
  }
  if (status === 'imported') {
    return 'default'
  }
  return 'secondary'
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [result, setResult] = useState<MagpieFullImportResult | null>(null)
  const disabled =
    busy ||
    model.accountRuntimeUnavailable ||
    !model.apiAccountsAvailable ||
    model.claudeAction !== 'idle' ||
    model.codexAction !== 'idle'

  async function runImport(): Promise<void> {
    if (disabled) {
      return
    }
    setBusy(true)
    setResult(null)
    setError(false)
    try {
      const next = await model.importMagpieAllAccounts()
      if (mounted.current) {
        setResult(next)
      }
    } catch {
      if (mounted.current) {
        setError(true)
      }
    }
    if (mounted.current) {
      setBusy(false)
      onImported()
    }
  }

  const statuses = {
    imported: t('accounts.magpieAccounts.imported', 'Imported'),
    skipped: t('accounts.magpieAccounts.skipped', 'Already saved'),
    ignored: t('accounts.magpieAccounts.ignored', 'Incompatible or hidden'),
    failed: t('accounts.magpieAccounts.failed', 'Could not save')
  }
  const destinations: Record<string, string> = {
    codex: 'Codex',
    claude: 'Claude',
    opencode: 'OpenCode',
    devin: 'Devin'
  }
  const loginRows: ImportRow[] = result
    ? result.login.items
        .filter((item) => item.kind === 'login')
        .map((item) => ({
          id: `login:${item.id}`,
          label: item.label || item.agent,
          destination: item.destination,
          status: item.status,
          needsSignIn: item.needsSignIn
        }))
    : []
  const apiRowsFromLogin: ImportRow[] = result
    ? result.login.items
        .filter((item) => item.kind === 'plugin-key')
        .map((item) => ({
          id: `plugin:${item.id}`,
          label: item.label || item.agent,
          destination: item.destination,
          status: item.status,
          needsSignIn: item.needsSignIn
        }))
    : []
  const apiRowsToShow = result
    ? [
        ...apiRowsFromLogin,
        ...apiRows('claude', result.api.claude),
        ...apiRows('codex', result.api.codex)
      ]
    : []
  const loginCounts = countRows(loginRows)
  const apiCounts = result
    ? addCounts(
        countRows(apiRowsToShow),
        { imported: 0, skipped: 0, failed: 0, ignored: result.api.claude.ignored },
        { imported: 0, skipped: 0, failed: 0, ignored: result.api.codex.ignored }
      )
    : { imported: 0, skipped: 0, failed: 0, ignored: 0 }
  const overallCounts = result ? addCounts(result.login, result.api.claude, result.api.codex) : null
  const summary = (counts: ImportCounts): string =>
    t(
      'accounts.magpieAccounts.groupSummary',
      '{{imported}} imported · {{skipped}} already saved · {{failed}} failed',
      counts
    )
  const renderRows = (rows: readonly ImportRow[]): React.JSX.Element => (
    <div className="divide-y divide-border">
      {rows.map((item) => (
        <div
          key={item.id}
          data-settings-row=""
          className="flex items-center justify-between gap-3 py-2 text-settings-detail"
        >
          <div className="min-w-0 wrap-anywhere">
            <span>{item.label}</span>
            <p className="text-muted-foreground">
              {[
                item.destination ? (destinations[item.destination] ?? item.destination) : null,
                item.needsSignIn && t('accounts.magpieAccounts.needsSignIn', 'Sign in again')
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Badge variant={statusVariant(item.status)} className="shrink-0">
            {statuses[item.status]}
          </Badge>
        </div>
      ))}
    </div>
  )

  return (
    <SettingsGroup title={t('accounts.magpieAccounts.title', 'Import from Magpie')}>
      <div data-settings-row="" className="flex flex-wrap items-center justify-between gap-3 py-3">
        <p className="min-w-0 flex-1 text-settings-detail text-muted-foreground">
          {t(
            'accounts.magpieAccounts.description',
            'Bring login accounts and API accounts from {{host}} into their matching Mio account lists. Existing accounts are kept and skipped.',
            { host: model.accountRuntimeSentenceLabel }
          )}
        </p>
        <Button size="sm" variant="outline" onClick={() => void runImport()} disabled={disabled}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {busy
            ? t('accounts.magpieAccounts.busy', 'Importing…')
            : t('accounts.magpieAccounts.action', 'Import all Magpie accounts')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="py-2 text-settings-detail text-destructive">
          {t(
            'accounts.magpieAccounts.error',
            'Could not finish importing Magpie accounts. Check the selected host and try again.'
          )}
        </p>
      ) : null}
      {result && overallCounts ? (
        loginRows.length === 0 && apiRowsToShow.length === 0 ? (
          <p role="status" className="py-2 text-settings-detail text-muted-foreground">
            {t('accounts.magpieAccounts.empty', 'No Magpie accounts found.')}
          </p>
        ) : (
          <div className="space-y-2 py-2">
            <div role="status" className="text-settings-detail text-muted-foreground">
              {t(
                'accounts.magpieAccounts.summary',
                '{{imported}} imported · {{skipped}} already saved · {{failed}} failed · {{ignored}} ignored',
                overallCounts
              )}
            </div>
            <SettingsGroupDisclosure
              label={t('accounts.magpieAccounts.loginTitle', 'Login accounts')}
              summary={summary(loginCounts)}
            >
              {loginRows.length > 0 ? (
                renderRows(loginRows)
              ) : (
                <p className="py-2 text-settings-detail text-muted-foreground">
                  {t('accounts.magpieAccounts.noLoginAccounts', 'No login accounts were imported.')}
                </p>
              )}
            </SettingsGroupDisclosure>
            <SettingsGroupDisclosure
              label={t('accounts.magpieAccounts.apiTitle', 'API accounts')}
              summary={summary(apiCounts)}
            >
              {apiRowsToShow.length > 0 ? (
                renderRows(apiRowsToShow)
              ) : (
                <p className="py-2 text-settings-detail text-muted-foreground">
                  {t('accounts.magpieAccounts.noApiAccounts', 'No API accounts were imported.')}
                </p>
              )}
            </SettingsGroupDisclosure>
          </div>
        )
      ) : null}
    </SettingsGroup>
  )
}

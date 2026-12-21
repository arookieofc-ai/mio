import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { requireWslAccountDistro } from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { MagpieAccountImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-account-import'
import { Button } from '../../ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import type { AccountsPaneSectionModel } from './accounts-pane-types'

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
  const [result, setResult] = useState<MagpieAccountImportResult | null>(null)
  const { accountOwner, accountRuntime } = model
  const disabled =
    busy ||
    model.accountRuntimeUnavailable ||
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
      const target =
        accountRuntime.runtime === 'wsl'
          ? { runtime: 'wsl', wslDistro: requireWslAccountDistro(accountRuntime.wslDistro) }
          : { runtime: 'host', wslDistro: null }
      const next = await callRuntimeRpc<MagpieAccountImportResult>(
        accountOwner,
        'accounts.magpieAccountImport',
        { target },
        { timeoutMs: 180_000 }
      )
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
  const destinations = { codex: 'Codex', claude: 'Claude', opencode: 'OpenCode', devin: 'Devin' }
  return (
    <SettingsGroup title={t('accounts.magpieAccounts.title', 'Magpie accounts')}>
      <div data-settings-row="" className="flex flex-wrap items-center justify-between gap-3 py-3">
        <p className="min-w-0 flex-1 text-settings-detail text-muted-foreground">
          {t(
            'accounts.magpieAccounts.description',
            'Import accounts from {{host}}. Copilot, Gemini and plugin credentials use separate OpenCode profiles. Plugin accounts require the corresponding plugin.',
            { host: model.accountRuntimeSentenceLabel }
          )}
        </p>
        <Button size="sm" variant="outline" onClick={() => void runImport()} disabled={disabled}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {busy
            ? t('accounts.magpieAccounts.busy', 'Importing…')
            : t('accounts.magpieAccounts.action', 'Import all accounts')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="py-2 text-settings-detail text-destructive">
          {t(
            'accounts.magpieAccounts.error',
            'Could not finish importing Magpie accounts. Check the selected host and try again.'
          )}
        </p>
      )}
      {result &&
        (result.items.length === 0 ? (
          <p role="status" className="py-2 text-settings-detail text-muted-foreground">
            {t('accounts.magpieAccounts.empty', 'No Magpie accounts found.')}
          </p>
        ) : (
          <SettingsGroupDisclosure
            label={t('accounts.magpieAccounts.details', 'Import results')}
            summary={
              <span role="status">
                {t(
                  'accounts.magpieAccounts.summary',
                  '{{imported}} imported · {{skipped}} already saved · {{failed}} failed · {{ignored}} ignored · {{signIn}} need sign-in',
                  {
                    imported: result.imported,
                    skipped: result.skipped,
                    failed: result.failed,
                    ignored: result.ignored,
                    signIn: result.items.filter((item) => item.needsSignIn).length
                  }
                )}
              </span>
            }
          >
            {result.items.map((item) => (
              <div
                key={item.id}
                data-settings-row=""
                className="flex items-center justify-between gap-3 py-2 text-settings-detail"
              >
                <div className="min-w-0 wrap-anywhere">
                  {item.label}
                  <p className="text-muted-foreground">
                    {[
                      item.agent !== item.destination && item.agent,
                      item.destination && destinations[item.destination],
                      item.kind === 'plugin-key' &&
                        t('accounts.magpieAccounts.pluginKey', 'Plugin API key')
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <span
                  className={
                    item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                  }
                >
                  {statuses[item.status]}
                  {item.needsSignIn && (
                    <> · {t('accounts.magpieAccounts.needsSignIn', 'Sign in again')}</>
                  )}
                </span>
              </div>
            ))}
          </SettingsGroupDisclosure>
        ))}
    </SettingsGroup>
  )
}

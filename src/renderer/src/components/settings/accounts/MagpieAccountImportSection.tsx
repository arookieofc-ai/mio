import { useEffect, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import { Checkbox } from '../../ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../ui/dialog'
import { Input } from '../../ui/input'
import { LoadingSpinner } from '../../ui/LoadingSpinner'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { serviceId, serviceName, type AccountTab } from './account-services'
import { ServiceIcon } from './AccountServicePicker'
import { importMagpieAccounts, type MagpieImportReport } from './magpie-account-import-client'

export function MagpieAccountImportSection({
  model,
  tab,
  service,
  renewLabel,
  onImported,
  onClose
}: {
  model: AccountsPaneSectionModel
  tab: AccountTab
  service?: string
  renewLabel?: string
  onImported: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const [report, setReport] = useState<MagpieImportReport | null>(null)
  const [picked, setPicked] = useState(new Set<string>())
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [reload, setReload] = useState(0)
  const [target] = useState(() => {
    const { accountOwner: owner, accountRuntime: runtime } = model
    return {
      owner,
      runtime,
      expectedEnvironmentPairingRevision:
        owner.kind === 'environment'
          ? captureRuntimeEnvironmentRequestRevision(owner.environmentId)
          : undefined
    }
  })
  useEffect(() => {
    let live = true
    void importMagpieAccounts(target, tab, () => live)
      .then((result) => {
        if (!live) {
          return
        }
        const items = result.items.filter(
          (item) =>
            (!service || serviceId(item.agent.replace(/^plugin:/, '')) === service) &&
            (!renewLabel || item.label === renewLabel)
        )
        setReport({ ...result, items })
        setPicked(
          new Set(items.filter((item) => item.status === 'available').map((item) => item.id))
        )
      })
      .catch(() => {
        if (live) {
          setReport({ items: [], failedStages: ['profiles'] })
        }
      })
    return () => {
      live = false
    }
  }, [target, tab, service, renewLabel, reload])

  const disabled =
    saving ||
    model.accountRuntimeUnavailable ||
    model.claudeAction !== 'idle' ||
    model.codexAction !== 'idle'
  const rows = report?.items ?? []
  const visible = rows.filter((row) =>
    [row.label, serviceName(row.agent), row.agent]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  )
  const fresh = visible.filter((row) => row.status === 'available')
  const selected = fresh.filter((row) => picked.has(row.id))
  const all = fresh.length > 0 && fresh.every((row) => picked.has(row.id))
  const count = rows.filter((row) => row.status === 'imported').length
  const failed = rows.filter((row) => row.status === 'failed').length
  const ready = t('accounts.directory.available', 'Ready to import')
  const statuses = {
    available: ready,
    imported: t('accounts.magpieAccounts.imported', 'Imported'),
    skipped: t('accounts.magpieAccounts.skipped', 'Already saved'),
    ignored: t('accounts.magpieAccounts.ignored', 'Incompatible or hidden'),
    failed: t('accounts.magpieAccounts.failed', 'Could not save')
  }
  async function save(): Promise<void> {
    if (!selected.length || disabled) {
      return
    }
    setSaving(true)
    const result = await importMagpieAccounts(target, tab, () => mounted.current, selected).catch(
      (): MagpieImportReport => ({ items: [], failedStages: ['profiles'] })
    )
    if (!mounted.current) {
      return
    }
    setSaving(false)
    setReport(result)
    setDone(true)
    setQuery('')
    onImported()
  }
  const category =
    tab === 'login'
      ? t('accounts.loginTitle', 'Login accounts')
      : t('accounts.directory.api', 'API management')
  function toggle(ids: string[], checked: boolean): void {
    setPicked((previous) => {
      const next = new Set(previous)
      for (const id of ids) {
        if (checked) {
          next.add(id)
        } else {
          next.delete(id)
        }
      }
      return next
    })
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" surface="security" busy={saving} scrollable>
        <DialogHeader>
          <DialogTitle>
            {t('accounts.magpieAccounts.title', 'Import from Magpie')} ·{' '}
            {service ? serviceName(service) : category}
          </DialogTitle>
          <DialogDescription>
            {done
              ? t('accounts.magpieAccounts.importedCount', '{{total}} imported', { total: count })
              : t(
                  'accounts.directory.review',
                  'Review entries on {{host}}. Importing keeps your current selection.',
                  { host: model.accountRuntimeSentenceLabel }
                )}
          </DialogDescription>
        </DialogHeader>
        {!report ? (
          <LoadingSpinner className="mx-auto my-5 size-5" />
        ) : (
          <>
            {report.failedStages.length > 0 && (
              <p role="alert" className="text-xs text-destructive">
                {t(
                  'accounts.directory.reviewError',
                  'Some entries changed or could not be read on {{host}}. Scan again to retry.',
                  { host: model.accountRuntimeSentenceLabel }
                )}
              </p>
            )}
            {failed > 0 && (
              <p role="alert" className="text-xs text-destructive">
                {t('accounts.magpieAccounts.failedCount', '{{total}} failed', { total: failed })}
              </p>
            )}
            {rows.length > 0 && !done && (
              <>
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('accounts.directory.find', 'Search services or accounts')}
                  aria-label={t('accounts.directory.find', 'Search services or accounts')}
                  disabled={saving}
                />
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={
                      all || (fresh.some((row) => picked.has(row.id)) ? 'indeterminate' : false)
                    }
                    disabled={saving || !fresh.length}
                    onCheckedChange={(value) =>
                      toggle(
                        fresh.map((row) => row.id),
                        value === true
                      )
                    }
                  />
                  {t('accounts.directory.pick', 'Select all available results · {{total}}', {
                    total: fresh.length
                  })}
                </label>
              </>
            )}
            <div className="max-h-[45vh] divide-y scrollbar-sleek overflow-y-auto px-0.5">
              {!visible.length && !report.failedStages.length && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {query
                    ? t('accounts.directory.empty', 'No matches')
                    : t('accounts.magpieAccounts.empty', 'No Magpie accounts found.')}
                </p>
              )}
              {visible.map((item, index) => {
                const available = item.status === 'available'
                const id = serviceId(item.agent.replace(/^plugin:/, ''))
                return (
                  <label key={item.id + index} className="flex items-center gap-2.5 py-2 text-xs">
                    {!done && (
                      <Checkbox
                        checked={available && picked.has(item.id)}
                        disabled={saving || !available}
                        onCheckedChange={(value) => toggle([item.id], value === true)}
                      />
                    )}
                    <ServiceIcon id={id} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {item.label || serviceName(id)}
                      </span>
                      <span className="text-muted-foreground">
                        {serviceName(id)}
                        {item.destination === 'opencode' && id !== 'opencode' && (
                          <> · {serviceName('opencode')}</>
                        )}
                      </span>
                    </span>
                    <span
                      className={
                        item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                      }
                    >
                      {item.needsSignIn && (available || !!renewLabel)
                        ? t('accounts.magpieAccounts.needsSignIn', 'Sign in again')
                        : statuses[item.status]}
                    </span>
                  </label>
                )
              })}
            </div>
          </>
        )}
        <DialogFooter>
          {report && (report.failedStages.length > 0 || failed > 0) && (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => {
                setReport(null)
                setDone(false)
                setQuery('')
                setReload((value) => value + 1)
              }}
            >
              {t('accounts.directory.rescan', 'Scan again')}
            </Button>
          )}
          <Button
            variant={done ? 'default' : 'ghost'}
            size="sm"
            disabled={saving}
            onClick={onClose}
          >
            {done
              ? t('accounts.directory.done', 'Done')
              : t('accounts.managedData.cancel', 'Cancel')}
          </Button>
          {!done && (
            <Button size="sm" onClick={() => void save()} disabled={disabled || !selected.length}>
              {saving && <LoadingSpinner className="size-4" />}
              {t('accounts.directory.importCount', 'Import selected ({{total}})', {
                total: selected.length
              })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

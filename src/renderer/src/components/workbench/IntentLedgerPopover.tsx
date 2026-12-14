import { useState } from 'react'
import { BookMarked, FileJson, Plus, Trash2 } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { IntentLedgerSource } from '../../../../shared/intent-ledger/intent-ledger'
import { useWorkbenchIntentLedger } from './use-workbench-intent-ledger'

function formatSourceLabel(source: IntentLedgerSource, t: ReturnType<typeof useTranslate>): string {
  if (source === 'hold-decision') {
    return t('auto.components.workbench.intent.sourceHold', 'Decision')
  }
  if (source === 'workflow-commit') {
    return t('auto.components.workbench.intent.sourceCommit', 'Commit')
  }
  return t('auto.components.workbench.intent.sourceManual', 'Rule')
}

export function IntentLedgerPopover({
  rootPath,
  host,
  connectionId,
  activeWorktreeId
}: {
  rootPath: string | null
  host: ExecutionHostId
  connectionId?: string
  activeWorktreeId?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [decision, setDecision] = useState('')
  const [why, setWhy] = useState('')
  const [pathsText, setPathsText] = useState('')

  const { entries, loading, saving, error, refresh, addEntry, deleteEntry, exportToRepoAndOpen } =
    useWorkbenchIntentLedger({
      rootPath,
      host,
      connectionId,
      activeWorktreeId
    })

  if (!rootPath) {
    return null
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      void refresh()
    }
  }

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault()
    const cleanDecision = decision.trim()
    const cleanWhy = why.trim()
    if (!cleanDecision || !cleanWhy) {
      return
    }
    const paths = pathsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const ok = await addEntry({ decision: cleanDecision, why: cleanWhy, paths })
    if (ok) {
      setDecision('')
      setWhy('')
      setPathsText('')
    }
  }

  const canSubmit = Boolean(decision.trim() && why.trim()) && !saving

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="outline">
          <BookMarked className="size-3.5 text-primary" />
          <span>
            {entries.length > 0
              ? t('auto.components.workbench.intent.triggerCount', 'Intent ({{count}})', {
                  count: entries.length
                })
              : t('auto.components.workbench.intent.triggerLabel', 'Intent')}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <div className="flex flex-col gap-3 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                {t('auto.components.workbench.intent.title', 'Intent Ledger')}
              </span>
              <span className="text-2xs text-muted-foreground">
                {t(
                  'auto.components.workbench.intent.subtitle',
                  'Prior decisions injected into workflows and code reviews.'
                )}
              </span>
            </div>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={saving}
              onClick={() => void exportToRepoAndOpen()}
            >
              <FileJson className="size-3.5" />
              {t('auto.components.workbench.intent.exportFile', '.mio/intent-ledger.json')}
            </Button>
          </div>

          {error ? (
            <p role="alert" className="break-words text-2xs text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto border-t border-border/60 pt-2 scrollbar-sleek">
            {loading && entries.length === 0 ? (
              <p className="py-2 text-2xs text-muted-foreground">
                {t('auto.components.workbench.intent.loading', 'Loading recorded intent...')}
              </p>
            ) : entries.length === 0 ? (
              <p className="py-2 text-2xs text-muted-foreground">
                {t(
                  'auto.components.workbench.intent.empty',
                  'No intent recorded yet. Workflow decisions and commits with Why bodies are captured automatically.'
                )}
              </p>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1 rounded-md border border-border/50 bg-muted/30 px-2.5 py-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant="referenceLabel">{formatSourceLabel(entry.source, t)}</Badge>
                      {entry.origin === 'repo' ? (
                        <Badge variant="referenceLabel">
                          {t('auto.components.workbench.intent.originRepo', 'Repo')}
                        </Badge>
                      ) : null}
                      {entry.paths.slice(0, 2).map((pathItem) => (
                        <code
                          key={pathItem}
                          className="max-w-40 truncate rounded bg-background/70 px-1 py-0.5 font-mono text-3xs text-muted-foreground"
                        >
                          {pathItem}
                        </code>
                      ))}
                    </div>
                    {entry.origin === 'local' ? (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-destructive"
                        disabled={saving}
                        aria-label={t('auto.components.workbench.intent.delete', 'Delete intent')}
                        onClick={() => void deleteEntry(entry.id)}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    ) : null}
                  </div>
                  <p className="font-medium text-foreground">{entry.decision}</p>
                  <p className="text-2xs text-muted-foreground">{entry.why}</p>
                </div>
              ))
            )}
          </div>

          <form
            className="flex flex-col gap-1.5 border-t border-border/60 pt-2"
            onSubmit={(event) => void handleAdd(event)}
          >
            <span className="text-2xs font-medium text-muted-foreground">
              {t('auto.components.workbench.intent.addHeading', 'Add a project constraint')}
            </span>
            <Input
              density="compact"
              value={decision}
              disabled={saving}
              onChange={(event) => setDecision(event.target.value)}
              placeholder={t(
                'auto.components.workbench.intent.decisionPlaceholder',
                'Decision (e.g. Keep token refresh atomic)'
              )}
            />
            <Input
              density="compact"
              value={why}
              disabled={saving}
              onChange={(event) => setWhy(event.target.value)}
              placeholder={t(
                'auto.components.workbench.intent.whyPlaceholder',
                'Why (e.g. Prevents concurrent tab logouts)'
              )}
            />
            <div className="flex items-center gap-1.5">
              <Input
                density="compact"
                variant="code"
                value={pathsText}
                disabled={saving}
                onChange={(event) => setPathsText(event.target.value)}
                placeholder={t(
                  'auto.components.workbench.intent.pathsPlaceholder',
                  'Optional paths (comma-separated)'
                )}
              />
              <Button type="submit" size="xs" variant="default" disabled={!canSubmit}>
                <Plus className="size-3.5" />
                {t('auto.components.workbench.intent.addAction', 'Add')}
              </Button>
            </div>
          </form>
        </div>
      </PopoverContent>
    </Popover>
  )
}

import { useState } from 'react'
import { ArrowLeft, Ellipsis, Network, RefreshCw, ScanSearch, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import type { ArchitectureChanges } from './use-architecture-changes'
import type { useArchitectureSnapshot } from './use-architecture-snapshot'
import { archifyCandidate } from './archify-candidate'
import { ArchitectureSections, type ArchitectureSection } from './ArchitectureSections'
import { snapshotLabel } from './snapshot-label'

type Props = {
  name: string
  section: ArchitectureSection
  onSelect: (section: ArchitectureSection) => void
  onClose: () => void
  changes: ArchitectureChanges
  generation: ReturnType<typeof useArchitectureSnapshot>
}

function Choice({
  label,
  value,
  options,
  onSelect
}: {
  label: string
  value: string
  options: { key: string; label: string }[]
  onSelect: (key: string) => void
}) {
  return (
    <Select value={value} onValueChange={onSelect}>
      <SelectTrigger aria-label={label} size="xs" className="max-w-52 min-w-0">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent className="max-w-80">
        {options.map((item) => (
          <SelectItem key={item.key} value={item.key}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ChangeScopes({
  changes,
  onSelect
}: {
  changes: ArchitectureChanges
  onSelect?: (selection: ArchitectureChanges['selection']) => void
}) {
  const t = useTranslate()
  const { selection, scopes, turns, refresh, isGit, head } = changes
  const select = onSelect ?? changes.setSelection
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">{t('architecture.range', 'Changes')}</span>
      <Choice
        label={t('architecture.range', 'Changes')}
        value={selection.key}
        options={scopes}
        onSelect={(key) => select({ key, turn: null })}
      />
      {turns.length > 0 && (
        <Choice
          label={t('architecture.turnScope', 'Conversation turns')}
          value={selection.turn ?? 'all'}
          options={[{ key: 'all', label: t('architecture.session', 'Entire session') }, ...turns]}
          onSelect={(key) => select({ ...selection, turn: key === 'all' ? null : key })}
        />
      )}
      {selection.key === 'commit' && head && (
        <span className="font-mono text-2xs text-muted-foreground">{head.slice(0, 8)}</span>
      )}
      {isGit && (
        <Button
          variant="ghost-muted"
          size="icon-xs"
          disabled={!changes.data}
          aria-label={t('architecture.refresh', 'Refresh Git changes')}
          title={t('architecture.refresh', 'Refresh Git changes')}
          onClick={refresh}
        >
          <RefreshCw />
        </Button>
      )}
    </div>
  )
}

export function ArchitectureToolbar({
  name,
  onClose,
  changes,
  generation,
  section,
  onSelect
}: Props) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { snapshot, generate, busy, error } = generation
  const [agent, setAgent] = useState<'codex' | 'claude'>(
    snapshot?.provider === 'claude' ? 'claude' : 'codex'
  )
  const scan = t('architecture.scan', 'Local scan')
  const exportLabel = t('architecture.exchange', 'Import or export map')
  const detail = t(
    'architecture.analyzeHint',
    'Run the selected agent on the workspace host. This uses your agent account.'
  )
  async function copy(format: 'archify' | 'mio') {
    if (!snapshot) {
      return
    }
    try {
      const candidate =
        format === 'archify' ? archifyCandidate(snapshot.graph, name, locale) : snapshot.graph
      await window.api.ui.writeClipboardText(JSON.stringify(candidate, null, 2))
      toast.success(t('architecture.copied', 'Map JSON copied'))
    } catch {
      toast.error(t('architecture.copyFailed', 'Failed to copy the diagram'))
    }
  }
  const errors = {
    project: t(
      'architecture.invalidProject',
      'Cannot load .mio/architecture.json. Check the file, its version and referenced source paths.'
    ),
    cache: t('architecture.cacheFailed', 'The map could not be saved on this device.'),
    scan: t('architecture.scanFailed', 'Local scan failed. Check the workspace and retry.'),
    agent: t(
      'architecture.agentFailed',
      'Analysis failed. Check the agent CLI, sign-in and host version, or retry.'
    ),
    empty: t('architecture.empty', 'No supported source files found. Try an agent analysis.')
  }
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t('architecture.close', 'Back to workspace')}
            onClick={onClose}
          >
            <ArrowLeft />
          </Button>
          <Network className="size-4 shrink-0" />
          <h1 id="architecture-page-title" className="shrink-0 text-sm font-semibold">
            {t('architecture.title', 'Project architecture')}
          </h1>
          <span className="max-w-48 truncate text-xs text-muted-foreground" title={name}>
            {name}
          </span>
        </div>
        {section !== 'knowledge' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  title={exportLabel}
                  aria-label={exportLabel}
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={Boolean(busy)} onSelect={() => generate('project')}>
                  {t('architecture.load', 'Load .mio/architecture.json')}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!snapshot} onSelect={() => void copy('mio')}>
                  {t('architecture.copyGraph', 'Copy Mio graph JSON')}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!snapshot} onSelect={() => void copy('archify')}>
                  {t('architecture.export', 'Copy Archify JSON')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              size="toolbar"
              disabled={Boolean(busy)}
              onClick={() => generate('scan')}
            >
              <ScanSearch />
              {scan}
            </Button>
            <Choice
              label={t('architecture.agent', 'Analysis agent')}
              value={agent}
              options={[
                { key: 'codex', label: formatAgentTypeLabel('codex') },
                { key: 'claude', label: formatAgentTypeLabel('claude') }
              ]}
              onSelect={(key) => setAgent(key === 'codex' ? 'codex' : 'claude')}
            />
            <Button
              size="toolbar"
              disabled={Boolean(busy)}
              title={detail}
              onClick={() => generate(agent)}
            >
              {busy === 'codex' || busy === 'claude' ? (
                <LoadingSpinner className="size-4" />
              ) : (
                <Sparkles />
              )}
              {t('architecture.analyze', 'Analyze with agent')}
            </Button>
          </div>
        )}
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <ArchitectureSections section={section} onSelect={onSelect} />
          {(section === 'map' || section === 'report') && <ChangeScopes changes={changes} />}
        </div>
        {section !== 'knowledge' && (
          <span
            className="flex items-center gap-1.5 text-2xs text-muted-foreground"
            role="status"
            aria-busy={Boolean(busy)}
          >
            {busy ? (
              <>
                <LoadingSpinner className="size-3" />
                {busy === 'project'
                  ? t('architecture.reading', 'Reading project map…')
                  : busy === 'scan'
                    ? t('architecture.scanning', 'Scanning source files…')
                    : t('architecture.running', 'Analyzing in the background…')}
              </>
            ) : (
              snapshot && snapshotLabel(snapshot, locale, t)
            )}
          </span>
        )}
      </div>
      {error && section !== 'knowledge' && (
        <div
          role="alert"
          className="border-b bg-status-warning-background px-4 py-2 text-xs text-status-warning-text"
        >
          {errors[error]}{' '}
          {snapshot &&
            error !== 'cache' &&
            t('architecture.retained', 'The previous map is still shown.')}
        </div>
      )}
    </>
  )
}

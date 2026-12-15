import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardCopy,
  FileJson,
  FileText,
  GitCompareArrows,
  TriangleAlert
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { buildImpactReport } from '../../../../shared/architecture/impact-report'
import { reportBaseline, type SnapshotHistory } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { impactDocument } from './impact-document'
import type { ReviewSection } from './impact-review'
import { reportMarkdown } from './report-markdown'
import { SourceEvidence, type OpenSource } from './SourceEvidence'

type Actions = { onOpen: OpenSource; onModule: (id: string) => void }

function visibleRows(section: ReviewSection, limit: number) {
  const seen = new Map<string, number>()
  return section.items.slice(0, limit).map((item) => {
    // Redacted files and repeated project checks can have identical visible data.
    const identity = JSON.stringify(item)
    const count = seen.get(identity) ?? 0
    seen.set(identity, count + 1)
    return { item, key: `${identity}:${count}` }
  })
}

function ReportGroup({ section, onOpen, onModule }: Actions & { section: ReviewSection }) {
  const t = useTranslate()
  const [limit, show] = useState(6)
  return (
    <section className="rounded-lg border bg-card text-card-foreground">
      <header className="space-y-1.5 px-4 py-3">
        <h3 className="font-semibold">
          {section.title}
          <span className="ml-2 font-normal text-muted-foreground tabular-nums">
            {section.items.length}
          </span>
        </h3>
        {section.hint && <p className="leading-relaxed text-muted-foreground">{section.hint}</p>}
      </header>
      <ul>
        {visibleRows(section, limit).map(({ item, key }) => {
          const { file, moduleId, code } = item
          const text = (
            <span className={code ? 'font-mono text-2xs break-all' : 'break-words'}>
              {item.label}
            </span>
          )
          return (
            <li key={key} className="space-y-1.5 border-t px-4 py-2.5">
              {file || moduleId ? (
                <button
                  type="button"
                  className="flex w-full min-w-0 items-start justify-between gap-2 text-left hover:underline focus-visible:underline"
                  onClick={() =>
                    file ? onOpen({ path: file, line: 1 }) : moduleId && onModule(moduleId)
                  }
                >
                  {text}
                  <ArrowRight className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                </button>
              ) : (
                text
              )}
              {item.note && (
                <p className="text-2xs break-words text-muted-foreground">{item.note}</p>
              )}
              {item.sources?.map((source) => (
                <SourceEvidence
                  key={`${source.path}:${source.line}`}
                  source={source}
                  onOpen={item.historical ? undefined : onOpen}
                />
              ))}
            </li>
          )
        })}
      </ul>
      {section.items.length > limit && (
        <div className="border-t px-3 py-1.5">
          <Button variant="ghost" size="xs" onClick={() => show(limit + 30)}>
            {t('architecture.showReportRows', 'Show more · {{count}} left', {
              count: section.items.length - limit
            })}
          </Button>
        </div>
      )}
    </section>
  )
}

type Props = Actions & {
  root: string
  history: SnapshotHistory
  changes: Pick<
    ArchitectureChanges,
    'data' | 'selection' | 'head' | 'sessionNumber' | 'turnNumber' | 'overlaps'
  >
  onCompare: () => void
  copyText: (text: string) => Promise<void>
}
export function ImpactReportView({
  root,
  history,
  changes,
  onOpen,
  onModule,
  onCompare,
  copyText
}: Props) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const {
    data,
    selection: { key },
    head,
    sessionNumber,
    turnNumber,
    overlaps
  } = changes
  const [copied, setCopied] = useState<{ format: string; report: unknown }>()
  const [failed, setFailed] = useState(false)
  const view = useMemo(() => {
    if (!data || data.unavailable || !data.files.length || key === 'overview') {
      return null
    }
    const report = buildImpactReport({
      root,
      files: data.files,
      turnStarts: data.turnStarts,
      overlaps,
      truncated: data.truncated,
      snapshot: history.snapshots[0],
      baseline: reportBaseline(history),
      scope: {
        kind: key === 'working' || key === 'commit' ? key : 'session',
        sessionNumber,
        turnNumber,
        head
      }
    })
    return { report, doc: impactDocument(report, t, locale) }
  }, [root, data, key, history, head, sessionNumber, turnNumber, overlaps, t, locale])
  if (!view) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
        <FileText className="size-6" />
        {!data
          ? t('architecture.loading', 'Reading changes…')
          : data.unavailable
            ? t('architecture.unavailable', 'Changes unavailable. Choose another scope or refresh.')
            : t(
                'architecture.selectChanges',
                'Choose a session, turn or Git scope with file changes to see a report.'
              )}
      </div>
    )
  }
  const { doc, report } = view
  const copy = async (format: 'md' | 'json') => {
    try {
      await copyText(format === 'md' ? reportMarkdown(doc) : JSON.stringify(report, null, 2))
      setCopied({ format, report })
      setFailed(false)
      toast.success(t('architecture.copiedReport', 'Report copied'))
    } catch {
      setFailed(true)
    }
  }
  const group = (section: ReviewSection) => (
    <ReportGroup key={section.title} section={section} onOpen={onOpen} onModule={onModule} />
  )
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto text-xs">
      <article className="mx-auto max-w-6xl space-y-4 px-4 py-4 @3xl/arch:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold">{doc.title}</h2>
            <p className="text-muted-foreground">
              {doc.subtitle}
              {head && <span className="ml-2 font-mono">{head.slice(0, 8)}</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="outline" onClick={() => void copy('md')}>
              {copied?.report === report && copied.format === 'md' ? <Check /> : <ClipboardCopy />}
              {t('architecture.copyMarkdown', 'Copy Markdown')}
            </Button>
            <Button size="xs" variant="outline" onClick={() => void copy('json')}>
              {copied?.report === report && copied.format === 'json' ? <Check /> : <FileJson />}
              {t('architecture.copyReportJson', 'Copy JSON')}
            </Button>
          </div>
        </header>
        {failed && (
          <p role="alert" className="text-destructive">
            {t(
              'architecture.reportCopyFailed',
              'Could not copy the report. Check clipboard access.'
            )}
          </p>
        )}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-y py-3 font-medium tabular-nums">
            {doc.facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
            {doc.lines && (
              <span className="flex gap-1.5 font-mono">
                <span className="text-status-success">+{doc.lines.added}</span>
                <span className="text-destructive">−{doc.lines.removed}</span>
              </span>
            )}
          </div>
          {doc.groups.map((group) => (
            <div key={group.title} className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-muted-foreground">{group.title}</span>
              {group.items.map((mod) => (
                <Button
                  key={mod.id}
                  variant="outline"
                  size="xs"
                  className="max-w-full"
                  onClick={() => onModule(mod.id)}
                >
                  <span className="truncate">{mod.label}</span>
                  <ArrowRight />
                </Button>
              ))}
            </div>
          ))}
          <p className="leading-relaxed text-muted-foreground">
            {doc.description} {doc.conclusion}
          </p>
          {doc.warnings.length > 0 && (
            <div className="flex items-start gap-2 rounded-md bg-status-warning-background px-3 py-2 text-status-warning-text">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <div className="space-y-1">
                {doc.warnings.map((message) => (
                  <p key={message}>{message}</p>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 @3xl/arch:grid-cols-5">
          <div className="min-w-0 space-y-4 @3xl/arch:col-span-3">{doc.sections.map(group)}</div>
          <aside className="min-w-0 space-y-4 @3xl/arch:col-span-2">
            {doc.review.map(group)}
            <div className="space-y-1.5 text-2xs break-words text-muted-foreground">
              <p>{doc.current}</p>
              {doc.previous && <p>{doc.previous}</p>}
              <Button variant="outline" size="xs" onClick={onCompare}>
                <GitCompareArrows />
                {t('architecture.compareTab', 'Compare snapshots')}
              </Button>
            </div>
          </aside>
        </div>
      </article>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  GRAPH_DIFF_PAGE_SIZE,
  type GraphComparison
} from '../../../../shared/architecture/knowledge-graph-diff'
import type { useKnowledgeGraph } from './use-knowledge-graph'

export function KnowledgeGraphComparison({
  state,
  digest,
  onSelect
}: {
  state: ReturnType<typeof useKnowledgeGraph>
  digest: string
  onSelect: (id: string) => void
}) {
  const { call, revision, running } = state
  const locale = useIntlLocale()
  const t = useTranslate()
  const [result, setResult] = useState<GraphComparison | null>()
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  const active = useRef<AbortController | null>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const lastRead = useRef({ offset: 0, save: false })
  const cache = useRef(new Map<string, Map<number, GraphComparison | null>>())
  useEffect(() => {
    cache.current.clear()
  }, [call, digest])
  const read = useCallback(
    async (offset: number, save = false) => {
      lastRead.current = { offset, save }
      active.current?.abort()
      const digestCache = cache.current.get(digest)
      if (!save && digestCache?.has(offset)) {
        const cached = digestCache.get(offset) ?? null
        digestCache.delete(offset)
        digestCache.set(offset, cached)
        setResult(cached)
        setFailed(false)
        setBusy(false)
        return
      }
      const request = new AbortController()
      active.current = request
      setBusy(true)
      setFailed(false)
      try {
        const data = await call<GraphComparison | null>(
          'project.architecture.knowledgeGraphCompare',
          { digest, offset, save },
          request.signal
        )
        if (!request.signal.aborted) {
          setResult(data)
          if (save) {
            cache.current.delete(digest)
          }
          const pages = cache.current.get(digest) ?? new Map<number, GraphComparison | null>()
          pages.delete(offset)
          pages.set(offset, data)
          cache.current.set(digest, pages)
          while (pages.size > 4) {
            pages.delete(pages.keys().next().value!)
          }
          while (cache.current.size > 2) {
            cache.current.delete(cache.current.keys().next().value!)
          }
        }
      } catch {
        if (!request.signal.aborted) {
          setFailed(true)
        }
      }
      if (!request.signal.aborted) {
        setBusy(false)
      }
    },
    [call, digest]
  )
  useEffect(() => {
    if (failed && !busy) {
      retryRef.current?.focus()
    }
  }, [busy, failed])
  useEffect(() => {
    void read(0)
    return () => active.current?.abort()
  }, [read, revision])
  const labels = {
    added: t('architecture.knowledgeAdded', 'Added'),
    removed: t('architecture.knowledgeRemoved', 'Removed'),
    modified: t('architecture.modified', 'Changed'),
    nodes: t('architecture.knowledgeNodes', 'Nodes'),
    edges: t('architecture.knowledgeEdges', 'Relationships')
  }
  function link({ name, id }: { name: string; id?: string }) {
    return id ? (
      <Button
        size="inlineText"
        variant="link"
        className="max-w-full text-left whitespace-normal"
        onClick={() => onSelect(id)}
      >
        {name}
      </Button>
    ) : (
      name
    )
  }
  const baseline = result?.baseline
  return (
    <section className="space-y-3 py-1" aria-busy={busy}>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {busy ? t('architecture.knowledgeCompareLoading', 'Loading graph comparison…') : null}
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          size="toolbar"
          variant="outline"
          disabled={running || busy || baseline?.digest === digest}
          onClick={() => void read(0, true)}
        >
          {baseline
            ? t('architecture.knowledgeReplace', 'Replace baseline with current graph')
            : t('architecture.knowledgeSave', 'Save current graph as baseline')}
        </Button>
        {busy && (
          <span className="inline-flex items-center gap-2 text-muted-foreground" role="status">
            <LoadingSpinner className="size-3.5" />
            {t('architecture.knowledgeCompareLoading', 'Loading graph comparison…')}
          </span>
        )}
        {result === null && (
          <p className="text-muted-foreground">
            {t(
              'architecture.knowledgeBaselineHint',
              'Save a baseline here, then update the graph to compare versions.'
            )}
          </p>
        )}
        {baseline && (
          <span className="text-muted-foreground">
            {t('architecture.baseline', 'Baseline')} ·{' '}
            {new Date(baseline.savedAt).toLocaleString(locale)} ·{' '}
            <code title={baseline.commit}>{baseline.digest.slice(0, 8)}</code> →{' '}
            <code>{digest.slice(0, 8)}</code>
          </span>
        )}
      </div>
      {failed && (
        <div role="alert" aria-live="assertive" className="flex flex-wrap items-center gap-2">
          <p className="text-status-warning-text">
            {t(
              'architecture.knowledgeCompareFailed',
              'Could not read or save the baseline. Check host storage and reload the graph.'
            )}
          </p>
          <Button
            ref={retryRef}
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void read(lastRead.current.offset, lastRead.current.save)}
          >
            {t('architecture.knowledgeRetryComparison', 'Retry comparison')}
          </Button>
        </div>
      )}
      {result && !failed && (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
            {(['nodes', 'edges'] as const).map((kind) => (
              <span key={kind}>
                <strong className="font-medium">{labels[kind]}</strong>
                {(['added', 'modified', 'removed'] as const).map((key) => (
                  <span className="ml-3 text-muted-foreground" key={key}>
                    {labels[key]} {result[kind][key]}
                  </span>
                ))}
              </span>
            ))}
          </div>
          {result.total === 0 && (
            <p role="status" className="text-muted-foreground">
              {t('architecture.knowledgeSame', 'Nodes and relationships match the baseline.')}
            </p>
          )}
          <ul className="divide-y">
            {result.items.map((item, index) => (
              <li
                key={result.offset + index}
                className="space-y-1 py-2 leading-relaxed wrap-anywhere"
              >
                <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                  <span className="text-muted-foreground">{labels[item.change]}</span>
                  {link(item)}
                  <code>{item.type}</code>
                  {item.target && <>→{link(item.target)}</>}
                </div>
                {item.fields?.map(({ key, before, after }) => (
                  <p key={key} className="text-muted-foreground">
                    <code>{key}</code> · {before} → {after}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {result.total > GRAPH_DIFF_PAGE_SIZE && (
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <Button
                size="xs"
                variant="outline"
                disabled={busy || result.offset === 0}
                onClick={() => void read(Math.max(0, result.offset - GRAPH_DIFF_PAGE_SIZE))}
              >
                {t('architecture.knowledgePageBack', 'Previous page')}
              </Button>
              {result.offset + 1}–{result.offset + result.items.length} / {result.total}
              <Button
                size="xs"
                variant="outline"
                disabled={busy || result.offset + GRAPH_DIFF_PAGE_SIZE >= result.total}
                onClick={() => void read(result.offset + GRAPH_DIFF_PAGE_SIZE)}
              >
                {t('architecture.knowledgePageNext', 'Next page')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

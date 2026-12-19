import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GraphRevisionChanges } from '../../../../shared/architecture/understand-anything-graph'
import type { ArchitectureChanges } from './use-architecture-changes'
import type { useKnowledgeGraph } from './use-knowledge-graph'

function ChangedPaths({ label, paths, count }: { label: string; paths: string[]; count: number }) {
  const t = useTranslate()
  return (
    <details className="min-w-0">
      <summary className="cursor-pointer text-status-warning-text">{label}</summary>
      <ul className="mt-1 space-y-0.5 font-mono break-all text-muted-foreground" dir="ltr">
        {paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
      {count > paths.length && (
        <span>
          {t('architecture.knowledgeOtherPaths', 'And {{count}} more paths', {
            count: count - paths.length
          })}
        </span>
      )}
    </details>
  )
}

export function KnowledgeGraphFreshness({
  commit,
  changes,
  call
}: {
  commit?: string
  changes: ArchitectureChanges
  call: ReturnType<typeof useKnowledgeGraph>['call']
}) {
  const t = useTranslate()
  const { working, ready } = changes
  const hash = commit?.trim().toLowerCase()
  const head = changes.head?.toLowerCase()
  const valid =
    hash && head && /^[0-9a-f]{7,64}$/.test(hash) && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(head)
  const same = valid && head.startsWith(hash)
  const [check, setCheck] = useState<{
    hash: string
    head: string
    result?: GraphRevisionChanges
  }>()
  useEffect(() => {
    if (!valid || same) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void call<GraphRevisionChanges>(
      'project.architecture.knowledgeGraphFreshness',
      { commit: hash, head },
      signal
    ).then(
      (result) => {
        if (!signal.aborted) {
          setCheck({ hash, head, result })
        }
      },
      () => {
        if (!signal.aborted) {
          setCheck({ hash, head })
        }
      }
    )
    return () => controller.abort()
  }, [call, hash, head, valid, same])
  if (!ready) {
    return null
  }
  const current = check && check.hash === hash && check.head === head ? check : undefined
  const result = current?.result
  const unknown = !valid || (!same && current && !result) || working?.truncated
  return (
    <div role="status" className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
      {unknown && (
        <span>
          {t('architecture.knowledgeUnverified', 'Could not fully verify the graph against Git.')}
        </span>
      )}
      {valid && !same && !current && <span>{t('architecture.loading', 'Reading changes…')}</span>}
      {!unknown && !working?.count && (same || result?.count === 0) && (
        <span>
          {t('architecture.knowledgeCurrent', 'No project changes since the recorded commit.')}
        </span>
      )}
      {result && result.count > 0 && (
        <ChangedPaths
          label={
            result.ahead && result.behind
              ? t(
                  'architecture.knowledgeDrift',
                  'Graph vs. HEAD · {{behind}} behind · {{ahead}} ahead · {{count}} files differ',
                  {
                    behind: result.behind,
                    ahead: result.ahead,
                    count: result.count
                  }
                )
              : result.behind
                ? t(
                    'architecture.knowledgeBehind',
                    'Graph is {{commits}} commits behind HEAD · {{count}} files differ',
                    { commits: result.behind, count: result.count }
                  )
                : t(
                    'architecture.knowledgeAhead',
                    'Graph is {{commits}} commits ahead of HEAD · {{count}} files differ',
                    { commits: result.ahead, count: result.count }
                  )
          }
          paths={result.paths}
          count={result.count}
        />
      )}
      {working && working.count > 0 && (
        <ChangedPaths
          label={t('architecture.knowledgeWorking', '{{count}} uncommitted paths may be missing', {
            count: working.count
          })}
          paths={working.paths}
          count={working.count}
        />
      )}
    </div>
  )
}

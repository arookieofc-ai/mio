import { useState } from 'react'
import { ArrowRight, Box, CheckSquare, FilePenLine, GitFork, Unplug } from 'lucide-react'
import type { ChangedFile, ChangeImpact } from '../../../../shared/architecture/change-impact'
import type { ProjectGraph, ProjectModule } from '../../../../shared/architecture/project-graph'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

import { SourceEvidence as Evidence, type OpenSource } from './SourceEvidence'

function FileList({ files, onOpen }: { files: ChangedFile[]; onOpen: OpenSource }) {
  const t = useTranslate()
  const [limit, setLimit] = useState(12)
  return (
    <div className="space-y-1.5">
      {files.slice(0, limit).map((file) => (
        <div key={file.path} className="flex items-start gap-2">
          <button
            type="button"
            className="min-w-0 flex-1 text-left font-mono text-2xs break-all hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-muted-foreground"
            dir="ltr"
            title={file.path}
            disabled={file.status === 'deleted'}
            onClick={() => onOpen({ path: file.path, line: 1 })}
          >
            {file.oldPath && <span className="text-muted-foreground">{file.oldPath} → </span>}
            {file.path}
          </button>
          {file.added !== undefined && file.removed !== undefined ? (
            <span className="shrink-0 font-mono text-2xs tabular-nums">
              <span className="text-status-success">+{file.added}</span>{' '}
              <span className="text-destructive">−{file.removed}</span>
            </span>
          ) : null}
          {file.status === 'deleted' && (
            <span className="text-2xs text-muted-foreground">
              {t('architecture.deleted', 'Deleted')}
            </span>
          )}
        </div>
      ))}
      {limit < files.length && (
        <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 50)}>
          {t('architecture.more', 'Show more files')}
        </Button>
      )}
    </div>
  )
}

type Props = {
  graph: ProjectGraph
  impact: ChangeImpact
  module?: ProjectModule
  onChoose: (id: string) => void
  onOpen: OpenSource
}

export function ImpactInspector({ graph, impact, module, onChoose, onOpen }: Props) {
  const t = useTranslate()
  const [referenceLimit, setReferenceLimit] = useState(5)
  const panel =
    'scrollbar-sleek min-h-0 shrink-0 basis-2/5 overflow-y-auto border-t bg-card text-xs @3xl/arch:w-80 @3xl/arch:basis-auto @3xl/arch:border-t-0 @3xl/arch:border-l'
  if (!module) {
    return (
      <aside className={panel}>
        <section className="space-y-3 p-4">
          <h2 className="flex items-center gap-1.5 font-semibold">
            <Unplug className="size-3.5" />
            {t('architecture.unmappedFiles', 'Unmapped paths · review manually')}
          </h2>
          <p className="leading-relaxed text-muted-foreground">
            {t(
              'architecture.missingOwner',
              'The map does not cover these paths. Refresh it or review their callers manually.'
            )}
          </p>
          <FileList files={impact.unmapped} onOpen={onOpen} />
        </section>
      </aside>
    )
  }
  const entry = impact.byId.get(module.id)
  const callers = graph.modules.filter((mod) =>
    impact.byId.get(mod.id)?.routes.some((route) => route.changed === module.id)
  )
  const shown = new Set(entry?.routes.flatMap((route) => route.via))
  const adjacent = graph.dependencies.filter(
    (edge) => !shown.has(edge) && (edge.from === module.id || edge.to === module.id)
  )
  function moduleLink(id: string) {
    const label = graph.modules.find((item) => item.id === id)?.label ?? id
    return (
      <button
        type="button"
        onClick={() => onChoose(id)}
        className="max-w-full truncate text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title={label}
      >
        {label}
      </button>
    )
  }
  return (
    <aside className={panel}>
      <div className="space-y-2 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Box className="size-4 shrink-0" />
          <span className="break-all">{module.label}</span>
        </h2>
        {module.description !== module.label && (
          <p className="text-xs leading-relaxed break-words text-muted-foreground">
            {module.description}
          </p>
        )}
        <Evidence source={module.source} onOpen={onOpen} />
        {module.paths.length > 1 && (
          <details>
            <summary className="cursor-pointer text-2xs text-muted-foreground">
              {t('architecture.paths', 'Owned paths · {{count}}', { count: module.paths.length })}
            </summary>
            {module.paths.map((path) => (
              <div key={path} className="mt-1 font-mono text-2xs break-all">
                {path}
              </div>
            ))}
          </details>
        )}
      </div>
      {entry?.files.length ? (
        <section className="space-y-2 border-t p-4">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <FilePenLine className="size-3.5 text-chart-1" />
            {t('architecture.directFiles', 'Changed files')} · {entry.files.length}
          </h3>
          <FileList key={module.id} files={entry.files} onOpen={onOpen} />
        </section>
      ) : null}
      {entry?.references.length ? (
        <section className="space-y-2 border-t p-4">
          <h3 className="font-semibold">
            {t('architecture.references', 'References to changed files')} ·{' '}
            {entry.references.length}
          </h3>
          {entry.references.slice(0, referenceLimit).map((ref) => (
            <div key={JSON.stringify(ref)} className="space-y-1">
              <Evidence source={ref.source} onOpen={onOpen} />
              <div className="flex items-start gap-1 font-mono text-2xs break-all">
                <ArrowRight className="size-3 shrink-0" />
                {ref.target}
              </div>
            </div>
          ))}
          {entry.references.length > referenceLimit && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setReferenceLimit(referenceLimit + 20)}
            >
              {t('architecture.moreReferences', 'Show more references')}
            </Button>
          )}
        </section>
      ) : null}
      {entry?.routes.length ? (
        <section className="space-y-3 border-t p-4">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <GitFork className="size-3.5 text-status-warning-text" />
            {t('architecture.why', 'Why this may be affected')}
          </h3>
          {entry.routes.map((route) => (
            <div key={route.changed} className="space-y-3 border-l-2 border-chart-5/50 pl-3">
              {route.via.map((edge) => (
                <div key={edge.from} className="space-y-1">
                  <div className="flex items-center gap-1">
                    {moduleLink(edge.from)}
                    <ArrowRight className="size-3 shrink-0" />
                    {moduleLink(edge.to)}
                  </div>
                  <p className="break-words text-muted-foreground">{edge.label}</p>
                  <Evidence source={edge.source} onOpen={onOpen} />
                </div>
              ))}
            </div>
          ))}
        </section>
      ) : null}
      {callers.length ? (
        <section className="space-y-2 border-t p-4">
          <h3 className="font-semibold">
            {t('architecture.callers', 'Modules that may depend on this change')}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {callers.map((mod) => (
              <Button
                key={mod.id}
                variant="outline"
                size="xs"
                className="max-w-full"
                onClick={() => onChoose(mod.id)}
              >
                <GitFork />
                <span className="truncate">{mod.label}</span>
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {module.checks.length > 0 && (
        <section className="space-y-2 border-t p-4">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <CheckSquare className="size-3.5" />
            {t('architecture.suggestions', 'Suggested checks · not run')}
          </h3>
          <ul className="list-disc space-y-2 pl-4 leading-relaxed">
            {module.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </section>
      )}
      {(adjacent.length > 0 || !shown.size) && (
        <section className="space-y-3 border-t p-4">
          <h3 className="font-semibold">
            {t('architecture.dependencies', 'Dependencies · caller → dependency')}
          </h3>
          {adjacent.length === 0 && (
            <p className="text-muted-foreground">
              {t('architecture.noEdges', 'No links were identified for this module.')}
            </p>
          )}
          {adjacent.map((edge) => (
            <div key={`${edge.from}>${edge.to}`} className="space-y-1">
              <div className="flex items-center gap-1">
                {moduleLink(edge.from)}
                <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                {moduleLink(edge.to)}
              </div>
              <p className="break-words text-muted-foreground">{edge.label}</p>
              <Evidence source={edge.source} onOpen={onOpen} />
            </div>
          ))}
        </section>
      )}
    </aside>
  )
}

import { useMemo, useState } from 'react'
import { Box, FilePenLine, GitFork, Network, Unplug } from 'lucide-react'
import { analyzeChanges, type ChangedFile } from '../../../../shared/architecture/change-impact'
import type { ArchitectureSource } from '../../../../shared/architecture/project-graph'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import type { ArchitectureSnapshot } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { ArchitectureMap } from './ArchitectureMap'
import { ImpactInspector } from './ImpactInspector'
import { ImpactFilePicker } from './ImpactFilePicker'

const NONE: ChangedFile[] = []
type Props = {
  snapshot: ArchitectureSnapshot
  root: string
  data: ArchitectureChanges['data']
  initialModule?: string
  overview: boolean
  head?: string
  onOpen: (source: ArchitectureSource) => void
}

export function ArchitectureView({
  snapshot,
  root,
  data,
  overview,
  head,
  onOpen,
  initialModule
}: Props) {
  const t = useTranslate()
  const { graph, truncated, provider } = snapshot
  const [selection, choose] = useState(initialModule)
  const [filter, setFilter] = useState(false)
  const [path, setPath] = useState<string>()
  const all = useMemo(() => analyzeChanges(graph, root, data?.files ?? NONE), [data, graph, root])
  const file = path ? all.files.find((item) => item.path === path) : undefined
  const impact = useMemo(
    () => (file ? analyzeChanges(graph, root, [file]) : all),
    [all, file, graph, root]
  )
  const focused = filter && impact.byId.size > 0
  const visible = useMemo(
    () =>
      focused
        ? {
            ...graph,
            modules: graph.modules.filter((mod) => impact.byId.has(mod.id)),
            dependencies: graph.dependencies.filter(
              (edge) => impact.byId.has(edge.from) && impact.byId.has(edge.to)
            )
          }
        : graph,
    [focused, impact, graph]
  )
  const selected =
    impact.unmapped.length && (selection === '' || (!selection && !impact.direct))
      ? undefined
      : (visible.modules.find((mod) => mod.id === selection) ??
        visible.modules.find((mod) => impact.byId.get(mod.id)?.files.length) ??
        visible.modules[0])
  const stale = head && snapshot.head && head !== snapshot.head
  const hint = !data
    ? t('architecture.loading', 'Reading changes…')
    : data.unavailable
      ? t('architecture.unavailable', 'Changes unavailable. Choose another scope or refresh.')
      : !overview && !data.files.length
        ? t('architecture.noChanges', 'No file changes recorded in this scope.')
        : overview
          ? t('architecture.direction', 'Arrows point from a caller to its dependency.')
          : t(
              'architecture.estimate',
              'Module dependencies suggest review areas. Only file references identify specific imports.'
            )
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b px-4 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <Box className="size-3.5 text-muted-foreground" />
          {t('architecture.modules', '{{count}} modules', { count: graph.modules.length })}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Network className="size-3.5 text-muted-foreground" />
          {t('architecture.links', '{{count}} dependencies', { count: graph.dependencies.length })}
        </span>
        {!overview && data && !data.unavailable && (
          <>
            {all.files.length > 1 && (
              <ImpactFilePicker
                files={all.files}
                selected={file?.path}
                onChoose={(value) => {
                  setPath(value)
                  choose(undefined)
                }}
              />
            )}
            <span className="inline-flex items-center gap-1.5">
              <FilePenLine className="size-3.5 text-chart-1" />
              {t('architecture.direct', 'Directly changed · {{count}}', { count: impact.direct })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GitFork className="size-3.5 text-status-warning-text" />
              {t('architecture.indirect', 'Potentially affected · {{count}}', {
                count: impact.indirect
              })}
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 enabled:cursor-pointer enabled:hover:underline"
              disabled={!impact.unmapped.length}
              aria-pressed={!selected}
              onClick={() => choose('')}
            >
              <Unplug className="size-3.5 text-muted-foreground" />
              {t('architecture.unmapped', 'Unmapped · {{count}}', {
                count: impact.unmapped.length
              })}
            </button>
            {impact.byId.size > 0 && (
              <Button
                className="ml-auto"
                variant={focused ? 'secondary' : 'outline'}
                aria-pressed={focused}
                size="xs"
                onClick={() => setFilter(!focused)}
              >
                {focused
                  ? t('architecture.showAll', 'Show full map')
                  : t('architecture.focus', 'Focus on impact')}
              </Button>
            )}
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col @3xl/arch:flex-row">
        <ArchitectureMap
          key={focused ? 'impact' : 'all'}
          graph={visible}
          impact={impact}
          selected={selected?.id ?? ''}
          onChoose={choose}
        />
        <ImpactInspector
          key={selected?.id ?? 'unmapped'}
          graph={graph}
          impact={impact}
          module={selected}
          onChoose={(id) => {
            if (!impact.byId.has(id)) {
              setFilter(false)
            }
            choose(id)
          }}
          onOpen={onOpen}
        />
      </div>
      <footer className="flex flex-wrap gap-x-3 gap-y-1 border-t px-4 py-2 text-2xs text-muted-foreground">
        <span>{hint}</span>
        <span>
          {provider === 'project'
            ? t('architecture.projectHint', 'Loaded from .mio/architecture.json.')
            : provider === 'scan'
              ? t(
                  'architecture.scanHint',
                  'Based on directories and relative JS, TS and Python imports.'
                )
              : t(
                  'architecture.inferred',
                  'Agent-inferred relationships. Verify at the cited source.'
                )}
        </span>
        {stale && (
          <span className="text-status-warning-text">
            {t('architecture.stale', 'HEAD changed since this map was generated. Refresh the map.')}
          </span>
        )}
        {(truncated || data?.truncated) && (
          <span className="text-status-warning-text">
            {t(
              'architecture.truncated',
              'Coverage is partial. Some files or relationships may be missing.'
            )}
          </span>
        )}
      </footer>
    </>
  )
}

import { useMemo, useState } from 'react'
import { Box, FileCode2, GitFork, Minus, Plus, RefreshCw, Network, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useTranslate } from '@/i18n/use-translate'
import type { ArchitectureSnapshot } from './architecture-snapshot'
import { SourceEvidence, type OpenSource } from './SourceEvidence'
import { ArchitectureMap } from './ArchitectureMap'
import { snapshotDifferenceModel, type DifferenceKind as Kind } from './snapshot-difference-model'
const icons = { modules: Box, dependencies: GitFork, references: FileCode2 }
const symbols = { added: Plus, removed: Minus, changed: RefreshCw }
type Props = {
  before: ArchitectureSnapshot
  after: ArchitectureSnapshot
  root: string
  onOpen?: OpenSource
}

export function SnapshotDifferences({ before, after, root, onOpen }: Props) {
  const t = useTranslate()
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const [search, setSearch] = useState('')
  const [limit, show] = useState(40)
  const [diagram, showDiagram] = useState(false)
  const [selected, selectModule] = useState('')
  const { graph, markers, rows, hasReferences } = useMemo(
    () => snapshotDifferenceModel(before, after, root),
    [before, after, root]
  )
  const relevant = selected ? rows.filter((row) => row.ids.includes(selected)) : rows
  const needle = search.trim().toLowerCase()
  const matches = relevant.filter(
    (row) =>
      (filter === 'all' || row.kind === filter) &&
      (!needle ||
        [row.label, row.detail, row.source.path].some((text) =>
          text?.toLowerCase().includes(needle)
        ))
  )
  const labels = {
    added: t('architecture.onlyTarget', 'Target only'),
    removed: t('architecture.onlyBase', 'Baseline only'),
    changed: t('architecture.modified', 'Changed')
  }
  return (
    <section className="space-y-3">
      {rows.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={diagram ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={diagram}
              onClick={() => {
                showDiagram(!diagram)
                selectModule('')
              }}
            >
              <Network />
              {diagram
                ? t('architecture.hideDiagram', 'Hide difference map')
                : t('architecture.showDiagram', 'Show difference map')}
            </Button>
            {diagram && (
              <span className="text-2xs text-muted-foreground">
                {t(
                  'architecture.diagramHint',
                  'Solid green links appear only in the target. Dashed links appear only in the baseline. Select a module to filter the list.'
                )}
              </span>
            )}
          </div>
          {diagram && (
            <div className="flex h-72 overflow-hidden rounded-lg border @3xl/arch:h-96">
              <ArchitectureMap
                graph={graph}
                markers={markers}
                selected={selected}
                onChoose={(id) => {
                  selectModule(id === selected ? '' : id)
                  setSearch('')
                  setFilter('all')
                  show(40)
                }}
              />
            </div>
          )}
          {selected && (
            <Button size="xs" variant="secondary" onClick={() => selectModule('')}>
              {graph.modules.find((mod) => mod.id === selected)?.label}
              <X />
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<Kind | 'all'>
          value={filter}
          size="xs"
          wrap
          ariaLabel={t('architecture.differenceFilter', 'Filter differences')}
          onValueChange={(value) => {
            setFilter(value)
            show(40)
          }}
          options={[
            {
              value: 'all',
              label: t('architecture.allDifferences', 'All'),
              count: relevant.length
            },
            {
              value: 'modules',
              label: t('architecture.moduleChanges', 'Modules'),
              count: relevant.filter((row) => row.kind === 'modules').length
            },
            {
              value: 'dependencies',
              label: t('architecture.edgeChanges', 'Dependencies'),
              count: relevant.filter((row) => row.kind === 'dependencies').length
            },
            {
              value: 'references',
              label: t('architecture.refChanges', 'File references'),
              disabled: !hasReferences,
              count: hasReferences
                ? relevant.filter((row) => row.kind === 'references').length
                : undefined
            }
          ]}
        />
        <Input
          className="min-w-0 @3xl/arch:w-60"
          density="compact"
          value={search}
          aria-label={t('architecture.searchDiff', 'Find a module or path')}
          placeholder={t('architecture.searchDiff', 'Find a module or path')}
          onChange={(event) => {
            setSearch(event.target.value)
            show(40)
          }}
        />
      </div>
      {!hasReferences && (
        <p className="text-muted-foreground">
          {t(
            'architecture.noReferenceData',
            'File comparison requires reference data in both snapshots.'
          )}
        </p>
      )}
      <div className="divide-y rounded-lg border bg-card text-card-foreground">
        {matches.slice(0, limit).map(({ kind, change, label, detail, source, ids }) => {
          const Icon = icons[kind]
          const SymbolIcon = symbols[change]
          return (
            <div
              key={JSON.stringify([kind, change, label, source.path, ids])}
              className="flex flex-wrap items-start gap-x-4 gap-y-1 px-3 py-3"
            >
              <div className="flex w-24 shrink-0 items-center gap-1.5 font-medium">
                <SymbolIcon
                  className={
                    change === 'added'
                      ? 'size-3.5 text-status-success'
                      : change === 'changed'
                        ? 'size-3.5 text-chart-1'
                        : 'size-3.5 text-muted-foreground'
                  }
                />
                {labels[change]}
              </div>
              <div className="min-w-0 basis-full space-y-1 @xl/arch:flex-1">
                <div className="flex items-start gap-1.5">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span
                    className={
                      kind === 'references'
                        ? 'font-mono text-2xs break-all'
                        : 'font-medium break-all'
                    }
                  >
                    {label}
                  </span>
                </div>
                {detail && <p className="break-all text-muted-foreground">{detail}</p>}
                <SourceEvidence
                  source={source}
                  onOpen={change === 'removed' ? undefined : onOpen}
                />
              </div>
            </div>
          )
        })}
        {!matches.length && (
          <p className="p-5 text-muted-foreground">
            {rows.length === 0
              ? t(
                  'architecture.noDelta',
                  'No differences found in module names, ownership, entry files or recorded relationships.'
                )
              : t('architecture.noDiffMatch', 'No differences match this filter.')}
          </p>
        )}
      </div>
      {matches.length > limit && (
        <Button size="xs" variant="outline" onClick={() => show(limit + 80)}>
          {t('architecture.moreDiff', 'Show more differences')}
        </Button>
      )}
    </section>
  )
}

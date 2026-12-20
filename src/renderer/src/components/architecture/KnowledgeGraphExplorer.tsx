import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Expand, LocateFixed, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import {
  MAX_CANVAS_NODES,
  MAX_EXPANSIONS
} from '../../../../shared/architecture/knowledge-graph-canvas'
import {
  MAX_GRAPH_QUERY_LENGTH,
  MAX_GRAPH_RESULTS,
  type KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import { KnowledgeGraphCanvas } from './KnowledgeGraphCanvas'
import { KnowledgeGraphImpact } from './KnowledgeGraphImpact'
import { KnowledgeGraphGuide } from './KnowledgeGraphGuide'
import { KnowledgeGraphComparison } from './KnowledgeGraphComparison'
import { KnowledgeGraphQuestion } from './KnowledgeGraphQuestion'
import { KnowledgeGraphRelationshipList } from './KnowledgeGraphRelationshipList'
import { GraphNodeDetail, GraphResult } from './KnowledgeGraphNode'
import type { OpenSource } from './SourceEvidence'
import type { ArchitectureChanges } from './use-architecture-changes'
import type { useKnowledgeGraph } from './use-knowledge-graph'
import { architectureScanRoot } from './architecture-snapshot'
import { knowledgeGraphChanges } from './knowledge-graph-changes'
import { knowledgeGraphImpactPath } from './knowledge-graph-impact-path'

type Props = {
  state: ReturnType<typeof useKnowledgeGraph>
  graph: Extract<KnowledgeGraphResponse, { status: 'ready' }>
  changes: ArchitectureChanges
  onOpen: OpenSource
  agent: 'claude' | 'codex'
}

export function KnowledgeGraphExplorer({ state, graph, changes, onOpen, agent }: Props) {
  const t = useTranslate()
  const { request, setRequest, scope, pending, sameCanvas, mode } = state
  const domain = mode === 'domain'
  const showSearch = mode === 'explore' || mode === 'impact' || domain
  const sourceScope = useMemo(
    () => knowledgeGraphChanges(architectureScanRoot(changes.workspace), changes.data),
    [changes.data, changes.workspace]
  )
  const search = t('architecture.knowledgeSearch', 'Search names, paths, tags and summaries')
  const trail = request.trail ?? []
  const location = trail.at(-1)
  const expanded = location?.expanded ?? []
  const searching = !location && !!request.text.trim()
  const canvas = !searching && sameCanvas ? graph.canvas : undefined
  const selected = pending ? location?.nodeId : graph.detail?.id
  const node = canvas?.nodes.find((item) => item.id === selected)
  const route = knowledgeGraphImpactPath(canvas?.nodes ?? [], node)
  const current = graph.detail
  const detailRef = useRef<HTMLElement>(null)
  const focusAfterAction = useRef(false)
  const previousSelected = useRef<string | undefined>(undefined)
  const [selectionAnnouncement, setSelectionAnnouncement] = useState('')
  const canExpand =
    canvas && canvas.nodes.length < MAX_CANVAS_NODES && expanded.length < MAX_EXPANSIONS
  const focus = useCallback(
    (id: string) => {
      focusAfterAction.current = true
      setRequest((previous) => ({
        ...previous,
        trail: [...(previous.trail ?? []), { nodeId: id, offset: 0, rootId: id }]
      }))
    },
    [setRequest]
  )
  const select = useCallback(
    (id: string) => {
      if (id === selected) {
        return
      }
      focusAfterAction.current = true
      setRequest((previous) => {
        const previousTrail = previous.trail ?? []
        const previousLocation = previousTrail.at(-1)
        if (!domain && canvas?.nodes.some((item) => item.id === id)) {
          return {
            ...previous,
            trail: [...previousTrail, { ...previousLocation, nodeId: id, offset: 0 }]
          }
        }
        return {
          ...previous,
          trail: [...previousTrail, { nodeId: id, offset: 0, rootId: id }]
        }
      })
    },
    [canvas, domain, selected, setRequest]
  )
  useEffect(() => {
    if (!selected || previousSelected.current === selected) {
      return
    }
    previousSelected.current = selected
    const name = node?.name ?? current?.name
    setSelectionAnnouncement(
      pending
        ? t('architecture.knowledgeSelectingNode', 'Loading selected node {{name}}', {
            name: name ?? selected
          })
        : t('architecture.knowledgeNodeSelected', 'Selected node {{name}}', {
            name: name ?? selected
          })
    )
  }, [current?.name, node?.name, pending, selected, t])
  useEffect(() => {
    if (!focusAfterAction.current || pending || !selected || !current) {
      return
    }
    detailRef.current?.focus({ preventScroll: true })
    focusAfterAction.current = false
  }, [current, pending, selected])
  if ((mode === 'ask' || mode === 'compare' || mode === 'tour') && !graph.digest) {
    return (
      <p>
        {t('architecture.knowledgeCanvasUnsupported', 'Update the Mio host to explore the graph.')}
      </p>
    )
  }
  if (mode === 'ask' && !graph.canGenerate) {
    return (
      <p>
        {t(
          'architecture.knowledgeAskHost',
          'Use a local workspace or a paired Mio host to ask about this graph.'
        )}
      </p>
    )
  }
  const comparing = mode === 'compare' && !location
  const source = current?.filePath ? sourceScope.sourceFile(current.filePath) : undefined
  const detail = !pending && current && (
    <GraphNodeDetail
      node={source ? { ...current, filePath: source.path } : current}
      onOpen={source?.status === 'deleted' ? undefined : onOpen}
      onSelect={select}
      offset={location?.offset ?? 0}
      onPage={(offset) =>
        setRequest({
          ...request,
          trail: [...trail.slice(0, -1), { ...location, nodeId: current.id, offset }]
        })
      }
    />
  )
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {selectionAnnouncement}
      </span>
      {mode === 'compare' && graph.digest && (
        <div hidden={!comparing}>
          <KnowledgeGraphComparison state={state} digest={graph.digest} onSelect={focus} />
        </div>
      )}
      {(showSearch || location) && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {showSearch && (
            <div className="relative min-w-48 flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                density="compact"
                inset="leadingIcon"
                aria-label={search}
                placeholder={search}
                maxLength={MAX_GRAPH_QUERY_LENGTH}
                value={request.text}
                onChange={(event) =>
                  setRequest({ text: event.target.value, mode: domain ? 'domain' : 'explore' })
                }
              />
            </div>
          )}

          {location && (
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() => setRequest({ ...request, trail: trail.slice(0, -1) })}
            >
              <ArrowLeft />
              {trail.length === 1 && mode === 'compare'
                ? t('architecture.knowledgeCompare', 'Compare versions')
                : trail.length === 1 && request.text.trim()
                  ? t('architecture.knowledgeBackResults', 'Back to results')
                  : t('architecture.knowledgeBackNode', 'Previous node')}
            </Button>
          )}
        </div>
      )}
      {mode === 'ask' && graph.digest && (
        <KnowledgeGraphQuestion
          key={graph.digest}
          state={state}
          agent={agent}
          digest={graph.digest}
          context={location && current}
          sourceScope={sourceScope}
          onOpen={onOpen}
          onSelect={focus}
        />
      )}
      {!searching && (mode === 'tour' || domain) && graph.guide && (
        <KnowledgeGraphGuide
          guide={graph.guide}
          domain={domain}
          selected={selected}
          onSelect={select}
          onChange={(guideIndex) => setRequest({ text: '', mode, guideIndex })}
        />
      )}
      {scope && (
        <KnowledgeGraphImpact
          scope={scope}
          changes={changes}
          impact={canvas?.impact}
          onChoose={(path) => setRequest({ text: '', mode: 'impact', path })}
        />
      )}
      {!comparing && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex items-center gap-2 text-muted-foreground"
        >
          {pending && !canvas ? (
            <>
              <LoadingSpinner className="size-3.5" />
              {t('architecture.knowledgeLoading', 'Reading knowledge graph…')}
            </>
          ) : searching ? (
            graph.total === 0 ? (
              t(
                'architecture.knowledgeEmpty',
                'No matching nodes. Try a different name, path or tag.'
              )
            ) : (
              t('architecture.knowledgeCount', 'Showing {{shown}} of {{total}} matches', {
                shown: graph.results.length,
                total: graph.total
              })
            )
          ) : !pending && location && !graph.detail ? (
            t('architecture.knowledgeNodeMissing', 'This node is no longer in the graph.')
          ) : !canvas ? (
            t(
              'architecture.knowledgeCanvasUnsupported',
              'Update the Mio host to explore the graph.'
            )
          ) : !graph.info.nodeCount ? (
            t(
              'architecture.knowledgeNoNodes',
              'The graph has no nodes. Rebuild it to analyze the project.'
            )
          ) : scope?.included.length && !canvas.nodes.length ? (
            t(
              'architecture.knowledgeNoImpact',
              'No paths matched. Check the selected changes or update the graph.'
            )
          ) : null}
        </div>
      )}
      {!comparing &&
        (canvas && canvas.nodes.length > 0 ? (
          <div className="flex min-h-fit flex-1 flex-col overflow-hidden rounded-lg border @3xl/arch:min-h-80 @3xl/arch:flex-row">
            <KnowledgeGraphCanvas
              canvas={canvas}
              selected={selected}
              route={route}
              onChoose={select}
            />
            <aside
              ref={detailRef}
              tabIndex={-1}
              aria-label={t('architecture.knowledgeNodeDetails', 'Selected node details')}
              className="scrollbar-sleek max-h-80 min-h-48 min-w-0 shrink-0 overflow-y-auto border-t bg-card px-3 @3xl/arch:max-h-none @3xl/arch:w-80 @3xl/arch:border-t-0 @3xl/arch:border-l"
            >
              {node && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {node.hidden > 0 && canExpand && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        const next = {
                          ...location,
                          nodeId: node.id,
                          offset: location?.offset ?? 0,
                          expanded: [...expanded, node.id]
                        }
                        setRequest({ ...request, trail: [...trail, next] })
                      }}
                    >
                      <Expand />
                      {t('architecture.knowledgeExpand', 'Expand neighbors')}
                    </Button>
                  )}
                  {(scope || node.id !== canvas.nodes[0]?.id || !canExpand) && (
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      disabled={pending}
                      onClick={() => focus(node.id)}
                    >
                      <LocateFixed />
                      {t('architecture.knowledgeFocus', 'Explore from here')}
                    </Button>
                  )}
                  {pending && <LoadingSpinner className="size-3.5" />}
                </div>
              )}
              {route.length > 1 && (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-1 gap-y-1">
                  <span className="text-muted-foreground">
                    {t('architecture.knowledgePath', 'Impact path')}
                  </span>
                  {route.map((step, index) => (
                    <span key={step.id} className="min-w-0 wrap-anywhere">
                      {index > 0 && (
                        <span aria-hidden className="text-muted-foreground">
                          ›{' '}
                        </span>
                      )}
                      {index === 0 ? (
                        step.name
                      ) : (
                        <Button
                          size="inlineText"
                          variant="link"
                          className="max-w-full whitespace-normal"
                          onClick={() => select(step.id)}
                        >
                          {step.name}
                        </Button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {detail}
              <KnowledgeGraphRelationshipList canvas={canvas} onSelect={select} />
            </aside>
          </div>
        ) : (
          !searching && detail
        ))}
      {!comparing && canvas && (canvas.truncated || (!canExpand && !!node?.hidden)) && (
        <span className="mt-2 text-muted-foreground">
          {t(
            'architecture.knowledgeLimited',
            'Showing part of the graph. Focus on a node or narrow the changes.'
          )}
        </span>
      )}
      {!pending && searching && graph.results.length > 0 && (
        <>
          <ul className="mt-2 divide-y border-t">
            {graph.results.map((node) => {
              const changed = node.filePath ? sourceScope.sourceFile(node.filePath) : undefined
              return (
                <GraphResult
                  key={node.id}
                  node={changed ? { ...node, filePath: changed.path } : node}
                  onOpen={changed?.status === 'deleted' ? undefined : onOpen}
                  onSelect={focus}
                />
              )
            })}
          </ul>
          {graph.results.length < graph.total && graph.results.length < MAX_GRAPH_RESULTS && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                focusAfterAction.current = false
                setRequest({ ...request, limit: MAX_GRAPH_RESULTS })
              }}
            >
              {t('architecture.knowledgeMore', 'Show first {{count}} matches', {
                count: Math.min(graph.total, MAX_GRAPH_RESULTS)
              })}
            </Button>
          )}
        </>
      )}
    </>
  )
}

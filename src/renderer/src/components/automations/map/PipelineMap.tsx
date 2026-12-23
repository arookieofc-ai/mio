import { useEffect, useId, useState } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  MiniMap,
  MarkerType,
  getNodesBounds,
  getViewportForBounds,
  useReactFlow,
  useStoreApi,
  type Dimensions,
  type Edge,
  type NodeChange,
  type Rect,
  type XYPosition
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import './pipeline-map.css'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { PipelineMapNode, pipelineNodeKind, type WorkflowMapNode } from './PipelineMapNode'
import { PipelineMapEdge } from './PipelineMapEdge'
import { PipelineMapTools } from './PipelineMapTools'
import { CARD_WIDTH, CARD_HEIGHT, MAP_FIT_OPTIONS, pipelineMapLayout } from './pipeline-map-layout'
import type { PipelineTopologyProps } from '../PipelineTopology'
import { pipelineLoopReentryEdges, pipelineLoopReentryKey } from '../pipeline-loop-reentry-model'
import { runtimePipelineNode } from '../../../../../shared/automations/pipeline-runtime'

const nodeTypes = { workflow: PipelineMapNode }
const edgeTypes = { route: PipelineMapEdge }
const routeColor = 'var(--workflow-progress)'
const idleColor = 'var(--muted-foreground)'
const selectedColor = 'var(--chart-2)'

function fittedViewport(
  bounds: Rect,
  { width, height }: Dimensions,
  padding = MAP_FIT_OPTIONS.padding
) {
  const { minZoom, maxZoom } = MAP_FIT_OPTIONS
  return getViewportForBounds(bounds, width, height, minZoom, maxZoom, padding)
}

function PipelineMapCanvas({
  graph,
  fill,
  toolbarStart,
  selected,
  onSelect,
  onConnect,
  detail,
  kinds,
  agents,
  defaultAgent,
  active,
  disabledNodes,
  visits,
  tasks,
  onSelectRound
}: PipelineTopologyProps) {
  const t = useTranslate()
  const instance = useId()
  const store = useStoreApi<WorkflowMapNode>()
  const { setViewport } = useReactFlow<WorkflowMapNode>()
  useEffect(() => {
    if (!fill) {
      return
    }
    return store.subscribe((current, previous) => {
      const { width, height, nodes } = current
      if (
        (width === previous.width && height === previous.height) ||
        !previous.width ||
        !previous.height ||
        !nodes.length
      ) {
        return
      }
      const bounds = getNodesBounds(nodes)
      const before = fittedViewport(bounds, previous)
      const [x, y, zoom] = previous.transform
      // Keep a manually positioned view centered on the same point.
      void setViewport(
        x === before.x && y === before.y && zoom === before.zoom
          ? fittedViewport(bounds, current)
          : {
              x: x + (width - previous.width) / 2,
              y: y + (height - previous.height) / 2,
              zoom
            }
      )
    })
  }, [fill, setViewport, store])
  const layout = pipelineMapLayout(graph)
  const [moved, setMoved] = useState(new Map<string, XYPosition>())
  const nodes: WorkflowMapNode[] = graph.nodes.map((node) => ({
    id: node.id,
    type: 'workflow',
    position: moved.get(node.id) ?? layout.get(node.id)!,
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    data: {
      title: node.name || node.id,
      caption:
        detail?.get(node.id)?.caption ||
        node.testGate?.command ||
        node.workerLaunch?.model ||
        node.model ||
        node.prompt ||
        node.id,
      kind: kinds?.get(node.id) ?? pipelineNodeKind(node),
      agent: runtimePipelineNode(node)
        ? undefined
        : (detail?.get(node.id)?.agent ??
          node.workerLaunch?.agent ??
          agents?.get(node.id) ??
          node.agent ??
          defaultAgent),
      active: active?.has(node.id) ?? false,
      entry: graph.entry.includes(node.id),
      current: selected === node.id,
      disabled: disabledNodes?.has(node.id) ?? false,
      select: onSelect
    }
  }))
  const routes = new Map(graph.edges.map((edge) => [`${edge.from}:${edge.to}`, edge]))
  const counts = new Map<string, number>()
  for (const visit of visits ?? []) {
    for (const to of visit.next ?? []) {
      const key = `${visit.nodeId}:${to}`
      if (!routes.has(key) && layout.has(visit.nodeId) && layout.has(to)) {
        routes.set(key, { from: visit.nodeId, to })
      }
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  const loopEdges = new Map(
    pipelineLoopReentryEdges({
      graph,
      visits: visits ?? [],
      taskStatuses: new Map((tasks ?? []).map((task) => [task.id, task.status]))
    }).map((edge) => [pipelineLoopReentryKey(edge), edge])
  )
  const edges: Edge[] = Array.from(routes, ([id, edge]) => {
    const from = moved.get(edge.from) ?? layout.get(edge.from)
    const to = moved.get(edge.to) ?? layout.get(edge.to)
    const back = from && to && to.x <= from.x
    const selectedRoute = edge.from === selected || edge.to === selected
    const loop = loopEdges.get(id)
    const count = loop?.count ?? counts.get(id)
    const returnRoute = (layout.get(edge.to)?.x ?? 0) <= (layout.get(edge.from)?.x ?? 0)
    const color = count
      ? routeColor
      : returnRoute
        ? 'var(--status-warning-text)'
        : selectedRoute
          ? selectedColor
          : idleColor
    return {
      id,
      source: edge.from,
      target: edge.to,
      type: 'route',
      sourceHandle: back ? 'return-out' : null,
      targetHandle: back ? 'return-in' : null,
      label: loop?.count
        ? onSelectRound
          ? undefined
          : `↺${loop.count}`
        : count
          ? `×${count}`
          : selectedRoute
            ? edge.when
            : undefined,
      data: loop
        ? {
            loop,
            loopLabel: t('automations.pipeline.loop.edgeTitle', '{{from}} → {{to}}', {
              from: edge.from,
              to: edge.to
            }),
            ...(onSelectRound
              ? { onSelectRound: (taskId: string) => onSelectRound(taskId, edge.to) }
              : {})
          }
        : undefined,
      ariaLabel: [edge.from, edge.to, edge.when].filter(Boolean).join(' · '),
      style: {
        stroke: color,
        strokeWidth: count || selectedRoute ? 2 : 1.5,
        strokeDasharray: returnRoute ? '5 3' : undefined
      },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 10, height: 10 }
    }
  })
  function moveNodes(changes: NodeChange<WorkflowMapNode>[]) {
    const moves = changes.flatMap((change) =>
      change.type === 'position' && change.position ? [[change.id, change.position] as const] : []
    )
    if (moves.length) {
      setMoved((previous) => new Map([...previous, ...moves]))
    }
  }
  const reset = () => {
    setMoved(new Map())
    return nodes.length
      ? getNodesBounds(nodes.map((node) => ({ ...node, position: layout.get(node.id)! })))
      : undefined
  }
  return (
    <section
      aria-label={t('automations.pipeline.graph', 'Task graph')}
      data-workflow-map=""
      className={cn(
        '@container/map min-w-0 overflow-hidden bg-background',
        fill ? 'flex min-h-64 flex-1 flex-col border-y' : 'rounded-lg border'
      )}
    >
      <PipelineMapTools nodes={nodes} onReset={reset} toolbarStart={toolbarStart} />
      <div
        className={
          fill
            ? 'min-h-0 flex-1'
            : [...layout.values()].some((point) => point.y !== 0)
              ? 'h-80 @lg/map:h-96'
              : 'h-64'
        }
      >
        <ReactFlow<WorkflowMapNode>
          id={instance}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={moveNodes}
          onInit={(flow) => {
            const first = nodes.find((node) => node.data.entry) ?? nodes[0]
            const size = store.getState()
            const { width, height } = size
            if (!first || !width || !height) {
              return
            }
            const fitted = fittedViewport(
              getNodesBounds(nodes),
              size,
              fill ? MAP_FIT_OPTIONS.padding : 0.1
            )
            const zoom = Math.min(1, (width - 32) / CARD_WIDTH)
            void flow.setViewport(
              fill || fitted.zoom >= Math.min(0.9, zoom)
                ? fitted
                : {
                    x: 16 - first.position.x * zoom,
                    y: height / 2 - (first.position.y + CARD_HEIGHT / 2) * zoom,
                    zoom
                  }
            )
          }}
          minZoom={MAP_FIT_OPTIONS.minZoom}
          maxZoom={2}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          nodesConnectable={Boolean(onConnect)}
          onConnect={(connection) => onConnect?.(connection.source, connection.target)}
          isValidConnection={(connection) =>
            !edges.some((e) => e.source === connection.source && e.target === connection.target)
          }
          nodeClickDistance={4}
          nodeDragThreshold={4}
          zoomOnDoubleClick={false}
        >
          <Background color="var(--muted-foreground)" gap={20} size={1} style={{ opacity: 0.3 }} />
          {nodes.length > 1 && (
            <MiniMap
              position="top-right"
              pannable
              zoomable
              ariaLabel={t('automations.map.overview', 'Workflow overview')}
              className="hidden overflow-hidden rounded border @md/map:block"
              style={{ width: 98, height: 54, backgroundColor: 'var(--card)' }}
              maskColor="color-mix(in srgb, var(--muted) 55%, transparent)"
              maskStrokeColor="var(--border)"
              nodeColor={(n) => (active?.has(n.id) ? routeColor : idleColor)}
            />
          )}
        </ReactFlow>
      </div>
    </section>
  )
}

export default function PipelineMap(props: PipelineTopologyProps) {
  return (
    <ReactFlowProvider>
      <PipelineMapCanvas {...props} />
    </ReactFlowProvider>
  )
}

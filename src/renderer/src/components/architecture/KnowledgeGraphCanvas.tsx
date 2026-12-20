import { useEffect, useId, useMemo, useState } from 'react'
import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type XYPosition
} from '@xyflow/react'
import { Box, CodeXml, FileCode2, FilePenLine, GitFork } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  CanvasNode,
  KnowledgeCanvas
} from '../../../../shared/architecture/knowledge-graph-canvas'
import { architectureEdgeTypes, MapFinder, MapZoom } from './ArchitectureMap'
import { architectureViewPadding, layoutArchitecture } from './architecture-layout'
import { useArchitectureRoutes } from './architecture-routes'

type Card = Node<{
  node: CanvasNode
  active: boolean
  onChoose: (id: string) => void
}>

function KnowledgeCard({ data }: NodeProps<Card>) {
  const t = useTranslate()
  const { node, active, onChoose } = data
  const { distance } = node
  const Icon = node.type === 'file' ? FileCode2 : node.type === 'function' ? CodeXml : Box
  return (
    <>
      <Handle type="target" position={Position.Left} className="opacity-0" />
      <button
        type="button"
        className={cn(
          'pointer-events-auto flex size-full cursor-grab flex-col justify-center gap-2 rounded-lg border bg-card px-3 text-left shadow-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
          distance === 0 && 'border-chart-1',
          distance !== undefined && distance > 0 && 'border-dashed border-chart-5',
          active && 'ring-2 ring-foreground/60 ring-offset-2 ring-offset-background'
        )}
        aria-pressed={active}
        onClick={() => onChoose(node.id)}
      >
        <span className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-semibold" title={node.name}>
            {node.name}
          </span>
        </span>
        <span
          dir="ltr"
          className="truncate font-mono text-2xs text-muted-foreground"
          title={node.filePath ?? node.id}
        >
          {node.filePath?.split('/').slice(-2).join('/') ?? node.id}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {distance === undefined ? (
            <span className="truncate">{node.type}</span>
          ) : distance === 0 ? (
            <>
              <FilePenLine className="size-3.5 text-chart-1" />
              {t('architecture.knowledgeInFile', 'In a changed file')}
            </>
          ) : (
            <>
              <GitFork className="size-3.5 text-status-warning-text" />
              {distance === 1
                ? t('architecture.knowledgeDirect', 'Direct dependent')
                : t('architecture.knowledgeIndirect', 'Indirect · {{count}} hops', {
                    count: distance
                  })}
            </>
          )}
          {node.hidden > 0 && <span className="ml-auto font-mono">+{node.hidden}</span>}
        </span>
      </button>
      <Handle type="source" position={Position.Right} className="opacity-0" />
    </>
  )
}

const nodeTypes = { knowledge: KnowledgeCard }

type Props = {
  canvas: KnowledgeCanvas
  selected?: string
  route: CanvasNode[]
  onChoose: (id: string) => void
}

function appendTopologyPart(parts: string[], value: string) {
  parts.push(`${value.length}:${value}`)
}

function knowledgeCanvasTopologyRevision(canvas: KnowledgeCanvas) {
  const parts = [`nodes:${canvas.nodes.length}`]
  for (const node of canvas.nodes) {
    appendTopologyPart(parts, node.id)
  }
  parts.push(`edges:${canvas.edges.length}`)
  for (const edge of canvas.edges) {
    appendTopologyPart(parts, edge.from)
    appendTopologyPart(parts, edge.to)
    appendTopologyPart(parts, edge.type)
    appendTopologyPart(parts, edge.both ? '1' : '0')
  }
  return parts.join('|')
}

export function pruneKnowledgeGraphPositions(
  positions: ReadonlyMap<string, XYPosition>,
  currentNodeIds: ReadonlySet<string>
) {
  return new Map([...positions].filter(([nodeId]) => currentNodeIds.has(nodeId)))
}

function CanvasFlow({
  canvas,
  selected,
  onChoose,
  route,
  topologyRevision
}: Props & { topologyRevision: string }) {
  const t = useTranslate()
  const instance = useId()
  const scene = useMemo(
    () => layoutArchitecture({ modules: canvas.nodes, dependencies: canvas.edges }),
    [canvas.edges, canvas.nodes]
  )
  const [positions, setPositions] = useState<Map<string, XYPosition>>(() => new Map())
  const currentNodeIds = useMemo(() => new Set(canvas.nodes.map((node) => node.id)), [canvas.nodes])
  const visiblePositions = useMemo(
    () => pruneKnowledgeGraphPositions(positions, currentNodeIds),
    [currentNodeIds, positions]
  )
  useEffect(() => {
    // Release positions for nodes removed from the current graph topology.
    // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- pruning is required to bound retained graph state.
    setPositions((previous) => {
      const pruned = pruneKnowledgeGraphPositions(previous, currentNodeIds)
      return pruned.size === previous.size ? previous : pruned
    })
  }, [currentNodeIds, topologyRevision])
  const paths = useArchitectureRoutes(scene)
  const options = useMemo(() => ({ maxZoom: 1, padding: architectureViewPadding(scene) }), [scene])
  const nodes: Card[] = canvas.nodes.map((node) => {
    const { x, y, width, height } = scene.boxes.get(node.id)!
    return {
      id: node.id,
      type: 'knowledge',
      position: visiblePositions.get(node.id) ?? { x, y },
      width,
      height,
      zIndex: 2,
      data: { node, active: selected === node.id, onChoose }
    }
  })
  const highlighted = new Map(route.map((node) => [node.id, node.via]))
  const edges: Edge[] = canvas.edges.map(({ from, to, type, both }, index) => {
    const direct = from === selected || to === selected
    const affected = highlighted.get(from) === to || highlighted.get(to) === from
    const color = affected
      ? 'var(--chart-5)'
      : direct
        ? 'var(--chart-1)'
        : 'var(--muted-foreground)'
    const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 }
    const path = visiblePositions.size ? undefined : paths?.[index]
    return {
      id: String(index),
      source: from,
      target: to,
      type: path ? 'archify' : 'default',
      data: path ? { path } : undefined,
      ariaLabel: type,
      markerStart: both ? marker : undefined,
      markerEnd: marker,
      zIndex: direct || affected ? 1 : 0,
      style: {
        stroke: color,
        strokeWidth: direct || affected ? 2 : 1.5,
        opacity: direct || affected ? 1 : 0.28
      }
    }
  })
  return (
    <ReactFlow
      id={instance}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={architectureEdgeTypes}
      fitView
      fitViewOptions={options}
      onInit={(flow) => {
        const active = nodes.find((item) => item.data.active)
        if (active && flow.getZoom() < 0.6) {
          void flow.fitView({ nodes: [active], maxZoom: 1 })
        }
      }}
      minZoom={0.05}
      maxZoom={2}
      nodesFocusable={false}
      edgesFocusable={false}
      nodesConnectable={false}
      nodeDragThreshold={4}
      nodeClickDistance={4}
      elementsSelectable={false}
      deleteKeyCode={null}
      onNodesChange={(changes) => {
        setPositions((previous) => {
          let changed = false
          const next = new Map(previous)
          for (const change of changes) {
            if (change.type === 'position' && change.position) {
              next.set(change.id, change.position)
              changed = true
            }
          }
          return changed ? next : previous
        })
      }}
    >
      <Background color="var(--muted-foreground)" gap={20} size={1} style={{ opacity: 0.28 }} />
      <MapFinder
        items={nodes.map(({ id, data }) => ({ id, label: data.node.name }))}
        selected={selected ?? ''}
        label={t('architecture.knowledgeFind', 'Find a visible node')}
        onChoose={onChoose}
      />
      <MapZoom options={options} />
    </ReactFlow>
  )
}

export function KnowledgeGraphCanvas(props: Props) {
  const t = useTranslate()
  const topologyRevision = useMemo(
    () => knowledgeCanvasTopologyRevision(props.canvas),
    [props.canvas]
  )
  return (
    <div
      role="region"
      className="min-h-72 min-w-0 flex-1 bg-muted/20"
      aria-label={t('architecture.knowledgeTab', 'Knowledge graph')}
    >
      <CanvasFlow topologyRevision={topologyRevision} {...props} />
    </div>
  )
}

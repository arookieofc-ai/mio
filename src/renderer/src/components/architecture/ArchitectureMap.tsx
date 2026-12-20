import { useId, useMemo } from 'react'
import {
  Background,
  BaseEdge,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  useStore,
  type Edge,
  type EdgeProps,
  type FitViewOptions
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import { Box, Focus, Minus, Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { ProjectGraph } from '../../../../shared/architecture/project-graph'
import type { ChangeImpact } from '../../../../shared/architecture/change-impact'
import { architectureViewPadding, layoutArchitecture } from './architecture-layout'
import { useArchitectureRoutes } from './architecture-routes'

import { ModuleNode, type ArchitectureNode } from './ArchitectureModuleNode'
import type { DiagramMarkers } from './snapshot-difference-model'
type RouteEdge = Edge<{ path: string }>
function ArchitectureEdge({ id, data, markerStart, markerEnd, style }: EdgeProps<RouteEdge>) {
  return (
    <BaseEdge
      id={id}
      path={data!.path}
      markerStart={markerStart}
      markerEnd={markerEnd}
      style={style}
    />
  )
}

const nodeTypes = { module: ModuleNode }
export const architectureEdgeTypes = { archify: ArchitectureEdge }

export function MapZoom({ options }: { options: FitViewOptions }) {
  const t = useTranslate()
  const flow = useReactFlow()
  const zoom = useStore((state) => Math.round(state.transform[2] * 100))
  return (
    <Panel
      position="bottom-right"
      className="flex items-center gap-1 rounded-md border bg-card p-1 shadow-xs"
    >
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out')}
        onClick={() => void flow.zoomOut()}
      >
        <Minus />
      </Button>
      <span className="min-w-10 text-center font-mono text-xs tabular-nums">{zoom}%</span>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in')}
        onClick={() => void flow.zoomIn()}
      >
        <Plus />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('auto.components.editor.ImageViewer.fitToView', 'Fit to view')}
        onClick={() => void flow.fitView(options)}
      >
        <Focus />
      </Button>
    </Panel>
  )
}

type Props = {
  graph: ProjectGraph
  impact?: ChangeImpact
  markers?: DiagramMarkers
  selected: string
  onChoose: (id: string) => void
  controls?: boolean
}

export function MapFinder({
  items,
  label,
  selected,
  onChoose
}: Pick<Props, 'selected' | 'onChoose'> & {
  items: { id: string; label: string }[]
  label: string
}) {
  const flow = useReactFlow()
  return (
    <Panel position="top-left" className="rounded-md bg-card">
      <Select
        value={selected}
        onValueChange={(id) => {
          onChoose(id)
          void flow.fitView({ nodes: [{ id }], maxZoom: 1 })
        }}
      >
        <SelectTrigger size="xs" className="max-w-52" aria-label={label}>
          <Box className="size-3" />
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {items.map((mod) => (
            <SelectItem key={mod.id} value={mod.id}>
              {mod.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Panel>
  )
}

export function ArchitectureMap({
  graph,
  impact,
  markers,
  selected,
  onChoose,
  controls = true
}: Props) {
  const t = useTranslate()
  const instance = useId()
  const scene = useMemo(() => layoutArchitecture(graph), [graph])
  const options = useMemo(() => ({ maxZoom: 1, padding: architectureViewPadding(scene) }), [scene])
  const paths = useArchitectureRoutes(scene)
  const nodes: ArchitectureNode[] = graph.modules.map((module) => {
    const { x, y, width, height } = scene.boxes.get(module.id)!
    return {
      id: module.id,
      type: 'module',
      zIndex: 2,
      position: { x, y },
      width,
      height,
      data: {
        module,
        marker: markers?.modules.get(module.id),
        impact: impact?.byId.get(module.id),
        active: selected === module.id,
        onChoose
      }
    }
  })
  const current = impact?.byId.get(selected)
  const routes =
    impact && current?.files.length
      ? [...impact.byId.values()].flatMap((item) =>
          item.routes.filter((route) => route.changed === selected)
        )
      : (current?.routes ?? [])
  const highlighted = new Set(routes.flatMap((route) => route.via))
  const edges: Edge[] = graph.dependencies.map((edge, index) => {
    const direct = selected === edge.from || selected === edge.to
    const affected = highlighted.has(edge)
    const change = markers?.edges.get(edge)
    const color =
      change === 'added'
        ? 'var(--status-success)'
        : change === 'removed'
          ? 'var(--muted-foreground)'
          : affected
            ? 'var(--chart-5)'
            : direct
              ? 'var(--chart-1)'
              : 'var(--muted-foreground)'
    return {
      id: `${edge.from}-${edge.to}-${index}`,
      source: edge.from,
      target: edge.to,
      type: paths ? 'archify' : 'smoothstep',
      data: paths ? { path: paths[index] } : undefined,
      style: {
        stroke: color,
        strokeDasharray: change === 'removed' ? '6 4' : undefined,
        strokeWidth: direct || affected || change ? 2 : 1.5,
        opacity:
          direct || affected || (change && !selected)
            ? 1
            : graph.dependencies.length > 12
              ? 0.14
              : 0.45
      },
      zIndex: direct ? 1 : 0,
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
      ariaLabel: edge.label
    }
  })
  return (
    <div
      role="region"
      className="min-h-0 min-w-0 flex-1 bg-muted/20"
      aria-label={t('architecture.map', 'Module dependencies')}
    >
      <ReactFlow
        key={graph.modules.map((mod) => mod.id).join(',')}
        id={instance}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={architectureEdgeTypes}
        minZoom={0.05}
        maxZoom={2}
        fitView
        fitViewOptions={options}
        nodesDraggable={false}
        nodesFocusable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        onEdgeClick={(_, edge) => onChoose(edge.source)}
      >
        <Background color="var(--muted-foreground)" gap={20} size={1} style={{ opacity: 0.28 }} />
        {controls && (
          <>
            <MapFinder
              items={graph.modules}
              label={t('architecture.find', 'Find module')}
              selected={selected}
              onChoose={onChoose}
            />
            <MapZoom options={options} />
          </>
        )}
      </ReactFlow>
    </div>
  )
}

import { lazy, Suspense, type ReactNode } from 'react'
import { cn } from '@/lib/class-names'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { PipelineVisit } from '../../../../shared/automations/automation-pipeline'
import type { MapGraph } from './map/pipeline-map-layout'
import type { MapNodeKind } from './map/PipelineMapNode'

export type PipelineMapDetail = { caption: string; agent?: TuiAgent }

export type PipelineTopologyTaskStatus = { id: string; status: string }

export type PipelineTopologyProps = {
  graph: MapGraph
  fill?: boolean
  toolbarStart?: ReactNode
  selected?: string
  onSelect: (id: string) => void
  onConnect?: (from: string, to: string) => void
  disabledNodes?: Set<string>
  detail?: ReadonlyMap<string, PipelineMapDetail>
  active?: Set<string>
  defaultAgent?: TuiAgent
  agents?: ReadonlyMap<string, TuiAgent>
  kinds?: Map<string, MapNodeKind>
  visits?: PipelineVisit[]
  /** Task statuses that explain a loop round, such as a failed worker. */
  tasks?: readonly PipelineTopologyTaskStatus[]
  /** Jump from a loop round chip to that round's visit. */
  onSelectRound?: (taskId: string, nodeId: string) => void
}

const PipelineMap = lazy(() => import('./map/PipelineMap'))

export function PipelineTopology(props: PipelineTopologyProps) {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className={cn(
            'bg-muted/30',
            props.fill ? 'min-h-64 flex-1 border-y' : 'h-80 rounded-lg border'
          )}
        />
      }
    >
      <PipelineMap {...props} />
    </Suspense>
  )
}

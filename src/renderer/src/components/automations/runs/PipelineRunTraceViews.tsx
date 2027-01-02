import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import type {
  PipelineExecution,
  PipelineGraph,
  PipelineVisit
} from '../../../../../shared/automations/automation-pipeline'
import type { PipelineNodeExecution } from '../../../../../shared/automations/pipeline-node-execution'
import type { OrchestrationSessionWorker } from '../../../../../shared/orchestration-session-workers'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { PipelineTopology, type PipelineMapDetail } from '../PipelineTopology'
import { PipelineHandoffSwimlanes } from './PipelineHandoffSwimlanes'
import { PipelineRunFlameTimeline } from './PipelineRunFlameTimeline'
import { PipelineTimingScrubView } from './PipelineTimingScrubView'
import type { RunTask } from './PipelineRunTrace'

export type PipelineTraceViewMode = 'topology' | 'swimlanes' | 'timeline' | 'timing'

function isPipelineTraceView(value: string): value is PipelineTraceViewMode {
  return value === 'topology' || value === 'swimlanes' || value === 'timeline' || value === 'timing'
}

/** Switches between graph topology, handoff swimlanes, and visit flame timeline for a pipeline run. */
export function PipelineRunTraceViewSwitch({
  view,
  onViewChange
}: {
  view: PipelineTraceViewMode
  onViewChange: (next: PipelineTraceViewMode) => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <ToggleGroup
      type="single"
      size="xs"
      variant="segmented-pill"
      className="w-fit"
      value={view}
      aria-label={t('automations.pipeline.view.label', 'Pipeline view')}
      onValueChange={(value) => {
        if (isPipelineTraceView(value)) {
          onViewChange(value)
        }
      }}
    >
      <ToggleGroupItem value="topology">
        {t('automations.pipeline.view.topology', 'Topology')}
      </ToggleGroupItem>
      <ToggleGroupItem value="swimlanes">
        {t('automations.pipeline.view.swimlanes', 'Swimlanes')}
      </ToggleGroupItem>
      <ToggleGroupItem value="timeline">
        {t('automations.pipeline.flame.timeline', 'Timeline')}
      </ToggleGroupItem>
      <ToggleGroupItem value="timing">
        {t('automations.pipeline.timing.tab', 'Timing')}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

/** Renders the active visual representation (topology, swimlanes, or flame timeline) for a run. */
export function PipelineRunTraceCanvas(props: {
  view: PipelineTraceViewMode
  graph: PipelineGraph
  pipeline: PipelineExecution
  visits: readonly PipelineVisit[]
  tasks: readonly RunTask[]
  workers: readonly OrchestrationSessionWorker[] | undefined
  target: RuntimeClientTarget
  resolved: Record<string, PipelineNodeExecution> | undefined
  detail: Map<string, PipelineMapDetail>
  activeDetail: Map<string, PipelineMapDetail>
  active: Set<string>
  stopped: string | boolean | undefined
  selectedNodeId: string | undefined
  selectedVisitId: string | undefined
  onSelectNode: (nodeId: string) => void
  onSelectRound: (taskId: string, nodeId: string) => void
  onSelectVisit: (taskId: string) => void
}): React.JSX.Element {
  const { view, pipeline, visits, tasks, workers, resolved, stopped } = props
  if (view === 'timeline' && visits.length > 0) {
    return (
      <PipelineRunFlameTimeline
        pipeline={pipeline}
        tasks={tasks}
        workers={workers}
        selected={props.selectedVisitId}
        onSelect={props.onSelectVisit}
      />
    )
  }

  if (view === 'swimlanes' && visits.length > 0) {
    return (
      <PipelineHandoffSwimlanes
        graph={props.graph}
        visits={[...visits]}
        tasks={tasks}
        workers={workers}
        stopped={stopped === true ? (pipeline.stopped ?? 'Run stopped.') : stopped}
        selectedNodeId={props.selectedNodeId}
        onSelectNode={props.onSelectNode}
        target={props.target}
      />
    )
  }

  if (view === 'timing' && visits.length > 0) {
    return (
      <PipelineTimingScrubView
        pipeline={pipeline}
        tasks={tasks}
        workers={workers}
        onSelect={props.onSelectVisit}
      />
    )
  }

  return (
    <PipelineTopology
      graph={props.graph}
      selected={props.selectedNodeId}
      onSelect={props.onSelectNode}
      detail={new Map([...props.detail, ...props.activeDetail])}
      agents={
        new Map(Object.entries(resolved ?? {}).map(([id, execution]) => [id, execution.agent]))
      }
      active={props.active}
      visits={[...visits]}
      tasks={tasks}
      onSelectRound={props.onSelectRound}
    />
  )
}

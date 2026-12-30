import { useState } from 'react'
import { List, Network } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Button } from '../ui/button'
import { PipelineTopology } from '../automations/PipelineTopology'
import type { MapNodeKind } from '../automations/map/PipelineMapNode'
import type { PipelineEdge } from '../../../../shared/automations/automation-pipeline'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { WorkflowNodeDef, WorkflowNodeKind, WorkflowPreset } from './workflow-presets'
import { WorkbenchAutomationBar, idleWorkflowStages } from './workbench-automation-bar'
import { workflowStepGroups } from './workflow-step-groups'

const detailsClassName = 'mx-auto w-full max-w-(--chat-content-max-width) px-4'

const stepKind: Record<WorkflowNodeKind, MapNodeKind> = {
  analyze: 'review',
  implement: 'worker',
  cli: 'command',
  verify: 'check',
  accept: 'review',
  commit: 'commit'
}

export function WorkbenchWorkflowMap({
  preset,
  defaultAgent,
  selected,
  onSelect,
  labelOf,
  onInsertNode,
  onDeleteNode
}: {
  preset: WorkflowPreset
  defaultAgent: TuiAgent
  selected?: string
  onSelect: (id: string) => void
  labelOf: (node: WorkflowNodeDef) => string
  onInsertNode: (index: number, kind: WorkflowNodeKind) => void
  onDeleteNode: (id: string) => void
}) {
  const t = useTranslate()
  const [showMap, setShowMap] = useState(true)
  const { nodes, regression, configurationError } = preset
  if (configurationError) {
    return (
      <p role="alert" className={cn(detailsClassName, 'text-sm text-destructive')}>
        {configurationError}
      </p>
    )
  }
  if (preset.id === 'bugfix' || preset.projectVerify) {
    return (
      <p className={cn(detailsClassName, 'text-sm text-muted-foreground')}>
        {t(
          'automations.regression.runPlan',
          'Mio investigates the reported defect, reproduces it, and checks the fix against the acceptance criterion for this Run.'
        )}
      </p>
    )
  }
  if (regression) {
    return (
      <div className={cn(detailsClassName, 'flex flex-col gap-2 text-sm')}>
        <p>{regression.criterion}</p>
        <code className="break-all text-xs">{regression.command}</code>
        <code className="break-all text-xs">{regression.verify}</code>
      </div>
    )
  }
  const { primary, repairFor, duplicateRepair } = workflowStepGroups(nodes)
  const stages = idleWorkflowStages(nodes, labelOf, defaultAgent)
  const steps = (
    <div className="p-4">
      <WorkbenchAutomationBar
        stages={stages}
        selectedNodeId={selected}
        onSelectNode={onSelect}
        onInsertNode={onInsertNode}
        onDeleteNode={onDeleteNode}
      />
    </div>
  )
  if (duplicateRepair || new Set(nodes.map((node) => node.id)).size !== nodes.length) {
    return steps
  }
  const viewSwitcher = (
    <div className="flex items-center gap-1">
      <Button
        size="sm"
        variant={showMap ? 'secondary' : 'ghost'}
        aria-pressed={showMap}
        onClick={() => setShowMap(true)}
      >
        <Network />
        {t('automations.map.title', 'Workflow map')}
      </Button>
      <Button
        size="sm"
        variant={showMap ? 'ghost' : 'secondary'}
        aria-pressed={!showMap}
        onClick={() => setShowMap(false)}
      >
        <List />
        {t('automations.map.steps', 'Steps')}
      </Button>
    </div>
  )
  if (!showMap) {
    return (
      <div className="flex flex-1 flex-col">
        <div className="border-y bg-card px-2 py-1">{viewSwitcher}</div>
        {steps}
      </div>
    )
  }
  const edges: PipelineEdge[] = []
  primary.forEach((node, index) => {
    const next = primary[index + 1]
    if (next) {
      edges.push({ from: node.id, to: next.id })
    }
    const repair = repairFor.get(node.id)
    if (repair) {
      edges.push({ from: node.id, to: repair.id }, { from: repair.id, to: node.id })
    }
  })
  return (
    <PipelineTopology
      fill
      toolbarStart={viewSwitcher}
      graph={{
        nodes: nodes.map((node) => ({
          id: node.id,
          name: labelOf(node),
          prompt: node.instruction || node.defaultDescription
        })),
        entry: primary[0] ? [primary[0].id] : [],
        edges
      }}
      kinds={new Map(nodes.map((node) => [node.id, stepKind[node.kind]]))}
      agents={
        new Map(stages.flatMap((stage) => (stage.agent ? [[stage.id, stage.agent] as const] : [])))
      }
      selected={selected}
      onSelect={onSelect}
    />
  )
}

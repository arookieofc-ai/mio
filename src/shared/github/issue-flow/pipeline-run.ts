import type { PipelineTask } from '../../pipeline/pipeline-task'
import {
  DEFAULT_MAX_REWORK_ROUNDS,
  type PipelineConfig,
  type PipelineStageStatus
} from './pipeline-config'

export type PipelineActor = 'human' | 'agent' | 'system'

export type PipelineBlockedReason =
  | 'rework_limit_reached'
  | 'protected_path_modified'
  | 'human_approval_required'

export type PipelineEvent = {
  type: string
  actor?: PipelineActor
}

export type PipelineRun = {
  taskId: string
  task?: PipelineTask
  stages: Record<string, PipelineStageStatus>
  completed: boolean
  reworkRounds?: number
  blockedReason?: PipelineBlockedReason | null
}

export function createPipelineRun(
  config: PipelineConfig,
  taskOrId: string | PipelineTask
): PipelineRun {
  const stages: Record<string, PipelineStageStatus> = {}
  for (const stage of config.stages) {
    stages[stage.id] = stage.id === config.initial ? 'active' : 'idle'
  }
  if (typeof taskOrId === 'string') {
    return { taskId: taskOrId, stages, completed: false }
  }
  return { taskId: taskOrId.id, task: taskOrId, stages, completed: false }
}

export function blockPipelineRun(
  config: PipelineConfig,
  run: PipelineRun,
  reason: PipelineBlockedReason
): PipelineRun {
  const active = config.stages.find((stage) => run.stages[stage.id] === 'active')
  if (run.completed || !active) {
    return run
  }
  return { ...run, stages: { ...run.stages, [active.id]: 'attention' }, blockedReason: reason }
}

/** A human reopens a blocked stage and gets a fresh rework budget. */
export function resumeBlockedPipelineRun(
  config: PipelineConfig,
  run: PipelineRun,
  targetStageId?: string
): PipelineRun {
  const target = config.stages.find((stage) =>
    targetStageId ? stage.id === targetStageId : run.stages[stage.id] === 'attention'
  )
  if (run.completed || !target) {
    return run
  }
  const stages = { ...run.stages }
  for (const stage of config.stages) {
    if (stages[stage.id] === 'active') {
      stages[stage.id] = 'idle'
    }
  }
  stages[target.id] = 'active'
  return { ...run, stages, reworkRounds: 0, blockedReason: null }
}

export function advancePipelineRun(
  config: PipelineConfig,
  run: PipelineRun,
  event: PipelineEvent
): PipelineRun {
  if (run.completed) {
    return run
  }
  const active = config.stages.find((stage) => run.stages[stage.id] === 'active')
  const transition = active?.on[event.type]
  if (!active || !transition) {
    return run
  }
  if (active.requiresHumanApproval && event.actor === 'agent') {
    return blockPipelineRun(config, run, 'human_approval_required')
  }
  const spent = run.reworkRounds ?? 0
  if (transition.countsAsRework && spent >= (config.maxReworkRounds ?? DEFAULT_MAX_REWORK_ROUNDS)) {
    return blockPipelineRun(config, run, 'rework_limit_reached')
  }
  const reworkRounds = transition.countsAsRework ? spent + 1 : spent
  const stages = { ...run.stages, [active.id]: transition.markCurrent ?? 'pass' }
  if (transition.goto === null) {
    return { ...run, stages, completed: true, reworkRounds, blockedReason: null }
  }
  stages[transition.goto] = 'active'
  return { ...run, stages, completed: false, reworkRounds, blockedReason: null }
}

import type { AgentsStepId } from '../../../../../shared/feature-education/explore/agents-orchestration-steps'
import {
  FEATURE_WALL_WORKFLOW_IDS,
  type FeatureWallWorkflowId
} from '../../../../../shared/feature-education/explore/feature-wall-workflows'
import type { ReviewStepId } from '../../../../../shared/feature-education/explore/review-steps'
import type { WorkbenchStepId } from '../../../../../shared/feature-education/explore/workbench-steps'
import {
  FEATURE_WALL_AGENT_STEP_IDS,
  FEATURE_WALL_REVIEW_STEP_IDS,
  FEATURE_WALL_WORKBENCH_STEP_IDS
} from './feature-wall-completion-progress'

const PERSISTED_WORKFLOW_IDS = new Set<FeatureWallWorkflowId>(FEATURE_WALL_WORKFLOW_IDS)
const VISITED_WORKFLOWS_STORAGE_KEY = 'mio.featureWall.visitedWorkflows.v1'
const COMPLETED_WORKFLOWS_STORAGE_KEY = 'mio.featureWall.completedWorkflows.v1'
const PERSISTED_AGENT_STEP_IDS = new Set(FEATURE_WALL_AGENT_STEP_IDS)
const VISITED_AGENT_STEPS_STORAGE_KEY = 'mio.featureWall.visitedAgentSteps.v1'
const COMPLETED_AGENT_STEPS_STORAGE_KEY = 'mio.featureWall.completedAgentSteps.v1'
const PERSISTED_WORKBENCH_STEP_IDS = new Set(FEATURE_WALL_WORKBENCH_STEP_IDS)
const VISITED_WORKBENCH_STEPS_STORAGE_KEY = 'mio.featureWall.visitedWorkbenchSteps.v1'
const COMPLETED_WORKBENCH_STEPS_STORAGE_KEY = 'mio.featureWall.completedWorkbenchSteps.v1'
const PERSISTED_REVIEW_STEP_IDS = new Set(FEATURE_WALL_REVIEW_STEP_IDS)
const VISITED_REVIEW_STEPS_STORAGE_KEY = 'mio.featureWall.visitedReviewSteps.v1'
const COMPLETED_REVIEW_STEPS_STORAGE_KEY = 'mio.featureWall.completedReviewSteps.v1'

function normalizePersistedIds<T extends string>(value: unknown, persisted: Set<T>): T[] {
  if (!Array.isArray(value)) {
    return []
  }
  const candidates = [...persisted]
  const seen = new Set<T>()
  for (const item of value) {
    const persistedId = typeof item === 'string' ? candidates.find((id) => id === item) : undefined
    if (persistedId !== undefined) {
      seen.add(persistedId)
    }
  }
  return [...seen]
}

function completionStorage<Id extends string>(storageKey: string, allowed: Set<Id>) {
  function read(): Set<Id> {
    if (typeof localStorage === 'undefined') {
      return new Set()
    }
    try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      return new Set(normalizePersistedIds(value, allowed))
    } catch {
      return new Set()
    }
  }

  function persist(id: Id): void {
    if (!allowed.has(id) || typeof localStorage === 'undefined') {
      return
    }
    try {
      const next = read()
      next.add(id)
      localStorage.setItem(storageKey, JSON.stringify([...next]))
    } catch {
      // Storage may be blocked; React state still preserves progress in the open modal.
    }
  }

  return { read, persist }
}

export function normalizeFeatureWallVisitedWorkflows(value: unknown): FeatureWallWorkflowId[] {
  return normalizePersistedIds(value, PERSISTED_WORKFLOW_IDS)
}

export function normalizeFeatureWallVisitedAgentSteps(value: unknown): AgentsStepId[] {
  return normalizePersistedIds(value, PERSISTED_AGENT_STEP_IDS)
}

export function normalizeFeatureWallVisitedWorkbenchSteps(value: unknown): WorkbenchStepId[] {
  return normalizePersistedIds(value, PERSISTED_WORKBENCH_STEP_IDS)
}

export function normalizeFeatureWallVisitedReviewSteps(value: unknown): ReviewStepId[] {
  return normalizePersistedIds(value, PERSISTED_REVIEW_STEP_IDS)
}

export const { read: readPersistedVisitedWorkflows, persist: persistVisitedWorkflow } =
  completionStorage(VISITED_WORKFLOWS_STORAGE_KEY, PERSISTED_WORKFLOW_IDS)
export const { read: readPersistedCompletedWorkflows, persist: persistCompletedWorkflow } =
  completionStorage(COMPLETED_WORKFLOWS_STORAGE_KEY, PERSISTED_WORKFLOW_IDS)
export const { read: readPersistedVisitedAgentSteps, persist: persistVisitedAgentStep } =
  completionStorage(VISITED_AGENT_STEPS_STORAGE_KEY, PERSISTED_AGENT_STEP_IDS)
export const { read: readPersistedCompletedAgentSteps, persist: persistCompletedAgentStep } =
  completionStorage(COMPLETED_AGENT_STEPS_STORAGE_KEY, PERSISTED_AGENT_STEP_IDS)
export const { read: readPersistedVisitedWorkbenchSteps, persist: persistVisitedWorkbenchStep } =
  completionStorage(VISITED_WORKBENCH_STEPS_STORAGE_KEY, PERSISTED_WORKBENCH_STEP_IDS)
export const {
  read: readPersistedCompletedWorkbenchSteps,
  persist: persistCompletedWorkbenchStep
} = completionStorage(COMPLETED_WORKBENCH_STEPS_STORAGE_KEY, PERSISTED_WORKBENCH_STEP_IDS)
export const { read: readPersistedVisitedReviewSteps, persist: persistVisitedReviewStep } =
  completionStorage(VISITED_REVIEW_STEPS_STORAGE_KEY, PERSISTED_REVIEW_STEP_IDS)
export const { read: readPersistedCompletedReviewSteps, persist: persistCompletedReviewStep } =
  completionStorage(COMPLETED_REVIEW_STEPS_STORAGE_KEY, PERSISTED_REVIEW_STEP_IDS)

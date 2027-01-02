import { useCallback, useState } from 'react'
import * as storage from './feature-wall-completion-persistence'

export type PersistedFeatureWallCompletionState = ReturnType<
  typeof usePersistedFeatureWallCompletion
>

function usePersistedCompletionSet<Id>(
  read: () => Set<Id>,
  persist: (id: Id) => void
): [Set<Id>, (id: Id) => void] {
  const [value, setValue] = useState(read)
  const mark = useCallback(
    (id: Id) => {
      persist(id)
      setValue((previous) => (previous.has(id) ? previous : new Set(previous).add(id)))
    },
    [persist]
  )
  return [value, mark]
}

export function usePersistedFeatureWallCompletion() {
  const [visitedWorkflows, markWorkflowVisited] = usePersistedCompletionSet(
    storage.readPersistedVisitedWorkflows,
    storage.persistVisitedWorkflow
  )
  const [visitedAgentSteps, markAgentStepVisited] = usePersistedCompletionSet(
    storage.readPersistedVisitedAgentSteps,
    storage.persistVisitedAgentStep
  )
  const [visitedWorkbenchSteps, markWorkbenchStepVisited] = usePersistedCompletionSet(
    storage.readPersistedVisitedWorkbenchSteps,
    storage.persistVisitedWorkbenchStep
  )
  const [visitedReviewSteps, markReviewStepVisited] = usePersistedCompletionSet(
    storage.readPersistedVisitedReviewSteps,
    storage.persistVisitedReviewStep
  )
  const [completedWorkflows, markWorkflowCompleted] = usePersistedCompletionSet(
    storage.readPersistedCompletedWorkflows,
    storage.persistCompletedWorkflow
  )
  const [completedAgentSteps, markAgentStepCompleted] = usePersistedCompletionSet(
    storage.readPersistedCompletedAgentSteps,
    storage.persistCompletedAgentStep
  )
  const [completedWorkbenchSteps, markWorkbenchStepCompleted] = usePersistedCompletionSet(
    storage.readPersistedCompletedWorkbenchSteps,
    storage.persistCompletedWorkbenchStep
  )
  const [completedReviewSteps, markReviewStepCompleted] = usePersistedCompletionSet(
    storage.readPersistedCompletedReviewSteps,
    storage.persistCompletedReviewStep
  )

  return {
    visitedWorkflows,
    visitedAgentSteps,
    visitedWorkbenchSteps,
    visitedReviewSteps,
    completedWorkflows,
    completedAgentSteps,
    completedWorkbenchSteps,
    completedReviewSteps,
    markWorkflowVisited,
    markAgentStepVisited,
    markWorkbenchStepVisited,
    markReviewStepVisited,
    markWorkflowCompleted,
    markAgentStepCompleted,
    markWorkbenchStepCompleted,
    markReviewStepCompleted
  }
}

import { useCallback, useEffect, useRef } from 'react'
import type { AgentsStepId } from '../../../../../shared/feature-education/explore/agents-orchestration-steps'
import type { FeatureWallWorkflowId } from '../../../../../shared/feature-education/explore/feature-wall-workflows'
import {
  buildFeatureWallTourDepthSummary,
  type FeatureWallTourDepthSummary
} from '../../../../../shared/feature-education/explore/feature-wall-tour-depth'
import type { ReviewStepId } from '../../../../../shared/feature-education/explore/review-steps'
import type { WorkbenchStepId } from '../../../../../shared/feature-education/explore/workbench-steps'
import { getFeatureWallCompletionProgress } from './feature-wall-completion-progress'

type FeatureWallSessionDepthInput = {
  isOpen: boolean
  hasConnectedTaskSource: boolean
  isCheckingTaskSources: boolean
  hasUsageAccount: boolean
  orchestrationSkillInstalled: boolean
  browserUseSkillInstalled: boolean
  githubConfigured: boolean
  aiCommitPrConfigured: boolean
  onTourDepthSummaryChange?: (summary: FeatureWallTourDepthSummary) => void
}

export type FeatureWallSessionDepthTracker = {
  markWorkflowVisitedForSession: (id: FeatureWallWorkflowId) => void
  markAgentStepVisitedForSession: (id: AgentsStepId) => void
  markWorkbenchStepVisitedForSession: (id: WorkbenchStepId) => void
  markReviewStepVisitedForSession: (id: ReviewStepId) => void
  getTourDepthSummary: () => FeatureWallTourDepthSummary
}

function emptySession(): {
  visitedWorkflows: Set<FeatureWallWorkflowId>
  visitedAgentSteps: Set<AgentsStepId>
  visitedWorkbenchSteps: Set<WorkbenchStepId>
  visitedReviewSteps: Set<ReviewStepId>
  lastGroupId: FeatureWallWorkflowId | null
} {
  return {
    visitedWorkflows: new Set(),
    visitedAgentSteps: new Set(),
    visitedWorkbenchSteps: new Set(),
    visitedReviewSteps: new Set(),
    lastGroupId: null
  }
}

export function useFeatureWallSessionDepth(
  input: FeatureWallSessionDepthInput
): FeatureWallSessionDepthTracker {
  const {
    isOpen,
    hasConnectedTaskSource,
    isCheckingTaskSources,
    hasUsageAccount,
    orchestrationSkillInstalled,
    browserUseSkillInstalled,
    githubConfigured,
    aiCommitPrConfigured,
    onTourDepthSummaryChange
  } = input
  const sessionDepthRef = useRef<ReturnType<typeof emptySession> | null>(null)
  const getSession = useCallback((): ReturnType<typeof emptySession> => {
    if (sessionDepthRef.current == null) {
      sessionDepthRef.current = emptySession()
    }
    return sessionDepthRef.current
  }, [])

  const getTourDepthSummary = useCallback((): FeatureWallTourDepthSummary => {
    const session = getSession()
    const progress = getFeatureWallCompletionProgress({
      ...session,
      hasConnectedTaskSource,
      isCheckingTaskSources,
      hasUsageAccount,
      orchestrationSkillInstalled,
      browserUseSkillInstalled,
      githubConfigured,
      aiCommitPrConfigured
    })
    return buildFeatureWallTourDepthSummary({
      ...progress,
      ...session
    })
  }, [
    aiCommitPrConfigured,
    browserUseSkillInstalled,
    getSession,
    githubConfigured,
    hasConnectedTaskSource,
    hasUsageAccount,
    isCheckingTaskSources,
    orchestrationSkillInstalled
  ])

  const publishTourDepthSummary = useCallback((): void => {
    onTourDepthSummaryChange?.(getTourDepthSummary())
  }, [getTourDepthSummary, onTourDepthSummaryChange])

  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false
      return
    }
    const openedNow = !wasOpenRef.current
    wasOpenRef.current = true
    if (openedNow) {
      // Reset per-session depth without importing persisted completion into telemetry.
      sessionDepthRef.current = emptySession()
    }
    publishTourDepthSummary()
  }, [isOpen, publishTourDepthSummary])

  const markWorkflowVisitedForSession = useCallback(
    (id: FeatureWallWorkflowId): void => {
      const session = getSession()
      session.lastGroupId = id
      session.visitedWorkflows.add(id)
      publishTourDepthSummary()
    },
    [getSession, publishTourDepthSummary]
  )
  const markAgentStepVisitedForSession = useCallback(
    (id: AgentsStepId): void => {
      getSession().visitedAgentSteps.add(id)
      publishTourDepthSummary()
    },
    [getSession, publishTourDepthSummary]
  )
  const markWorkbenchStepVisitedForSession = useCallback(
    (id: WorkbenchStepId): void => {
      getSession().visitedWorkbenchSteps.add(id)
      publishTourDepthSummary()
    },
    [getSession, publishTourDepthSummary]
  )
  const markReviewStepVisitedForSession = useCallback(
    (id: ReviewStepId): void => {
      getSession().visitedReviewSteps.add(id)
      publishTourDepthSummary()
    },
    [getSession, publishTourDepthSummary]
  )

  return {
    markWorkflowVisitedForSession,
    markAgentStepVisitedForSession,
    markWorkbenchStepVisitedForSession,
    markReviewStepVisitedForSession,
    getTourDepthSummary
  }
}

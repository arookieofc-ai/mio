import { useCallback, useEffect, useMemo, useState } from 'react'
import { FEATURE_WALL_WORKFLOW_IDS } from '../../../../../shared/feature-education/explore/feature-wall-workflows'
import type { FeatureWallTourDepthSummary } from '../../../../../shared/feature-education/explore/feature-wall-tour-depth'
import {
  getCommitMessageAgentCapability,
  isNamingOnlyTextAgent,
  isCustomAgentId,
  resolveCommitMessageAgentChoice
} from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { useAppStore } from '@/store/index'
import {
  FEATURE_WALL_AGENT_STEP_IDS,
  FEATURE_WALL_REVIEW_STEP_IDS,
  FEATURE_WALL_WORKBENCH_STEP_IDS,
  getFeatureWallCompletionProgress,
  type FeatureWallCompletionProgress
} from './feature-wall-completion-progress'
import { hasFeatureWallUsageTracking } from './feature-wall-usage-tracking'
import {
  usePersistedFeatureWallCompletion,
  type PersistedFeatureWallCompletionState
} from './use-persisted-feature-wall-completion'
import { useFeatureWallSessionDepth } from './use-feature-wall-session-depth'
import { useMountedRef } from '@/hooks/useMountedRef'

export type FeatureWallCompletionState = FeatureWallCompletionProgress &
  Pick<
    PersistedFeatureWallCompletionState,
    | 'markWorkflowVisited'
    | 'markAgentStepVisited'
    | 'markWorkbenchStepVisited'
    | 'markReviewStepVisited'
  > & {
    refreshUsageAccountState: () => Promise<void>
    getTourDepthSummary: () => FeatureWallTourDepthSummary
  }

function useRecordVisit<Id>(persist: (id: Id) => void, track: (id: Id) => void) {
  return useCallback(
    (id: Id) => {
      persist(id)
      track(id)
    },
    [track, persist]
  )
}

export function useFeatureWallCompletion(
  isOpen: boolean,
  hasConnectedTaskSource: boolean,
  isCheckingTaskSources: boolean,
  orchestrationSkillInstalled: boolean,
  browserUseSkillInstalled: boolean,
  options: { onTourDepthSummaryChange?: (summary: FeatureWallTourDepthSummary) => void } = {}
): FeatureWallCompletionState {
  const { onTourDepthSummaryChange } = options
  const settings = useAppStore((s) => s.settings)
  const mountedRef = useMountedRef()
  const preflightStatus = useAppStore((s) => s.preflightStatus)
  const rateLimits = useAppStore((s) => s.rateLimits)
  const fetchRateLimits = useAppStore((s) => s.fetchRateLimits)
  const githubConfigured =
    preflightStatus?.gh.installed === true && preflightStatus.gh.authenticated === true
  const commitMessageAi = settings?.commitMessageAi
  const resolvedCommitMessageAgent =
    settings && commitMessageAi?.enabled === true
      ? resolveCommitMessageAgentChoice(
          commitMessageAi.agentId,
          settings.defaultTuiAgent,
          settings.disabledTuiAgents
        )
      : null
  const aiCommitPrConfigured =
    commitMessageAi?.enabled === true &&
    (isCustomAgentId(resolvedCommitMessageAgent)
      ? (commitMessageAi.customAgentCommand ?? '').trim().length > 0
      : resolvedCommitMessageAgent
        ? getCommitMessageAgentCapability(resolvedCommitMessageAgent) !== undefined &&
          !isNamingOnlyTextAgent(resolvedCommitMessageAgent)
        : false)

  const [hasUsageAccount, setHasUsageAccount] = useState(false)
  const persistedCompletion = usePersistedFeatureWallCompletion()
  const {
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
  } = persistedCompletion

  const readUsageAccountState = useCallback(async (): Promise<boolean> => {
    const [claude, codex] = await Promise.all([
      window.api.claudeAccounts.list().catch(() => null),
      window.api.codexAccounts.list().catch(() => null)
    ])
    return hasFeatureWallUsageTracking({
      claudeManagedAccountCount: claude?.accounts.length ?? 0,
      codexManagedAccountCount: codex?.accounts.length ?? 0,
      claudeRateLimits: rateLimits.claude,
      codexRateLimits: rateLimits.codex
    })
  }, [rateLimits.claude, rateLimits.codex])

  const refreshUsageAccountState = useCallback(async (): Promise<void> => {
    const nextHasUsageAccount = await readUsageAccountState()
    if (mountedRef.current) {
      setHasUsageAccount(nextHasUsageAccount)
    }
  }, [mountedRef, readUsageAccountState])

  const sessionDepth = useFeatureWallSessionDepth({
    isOpen,
    hasConnectedTaskSource,
    isCheckingTaskSources,
    hasUsageAccount,
    orchestrationSkillInstalled,
    browserUseSkillInstalled,
    githubConfigured,
    aiCommitPrConfigured,
    onTourDepthSummaryChange
  })

  // Refresh on open and after external sign-in returns focus.
  useEffect(() => {
    if (isOpen) {
      void fetchRateLimits()
    }
  }, [fetchRateLimits, isOpen])

  useEffect(() => {
    if (!isOpen) {
      return
    }
    let stale = false
    const refresh = async (): Promise<void> => {
      const nextHasUsageAccount = await readUsageAccountState()
      if (stale) {
        return
      }
      setHasUsageAccount(nextHasUsageAccount)
    }
    void refresh()
    const onFocus = (): void => void refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      stale = true
      window.removeEventListener('focus', onFocus)
    }
  }, [isOpen, readUsageAccountState])

  const { inputs, currentProgress } = useMemo(() => {
    const inputs = {
      visitedWorkflows,
      visitedAgentSteps,
      visitedWorkbenchSteps,
      visitedReviewSteps,
      hasConnectedTaskSource,
      isCheckingTaskSources,
      hasUsageAccount,
      orchestrationSkillInstalled,
      browserUseSkillInstalled,
      githubConfigured,
      aiCommitPrConfigured
    }
    return { inputs, currentProgress: getFeatureWallCompletionProgress(inputs) }
  }, [
    aiCommitPrConfigured,
    browserUseSkillInstalled,
    githubConfigured,
    hasConnectedTaskSource,
    hasUsageAccount,
    isCheckingTaskSources,
    orchestrationSkillInstalled,
    visitedAgentSteps,
    visitedReviewSteps,
    visitedWorkbenchSteps,
    visitedWorkflows
  ])

  // Keep acknowledged tour checkmarks sticky across later setup polls.
  useEffect(() => {
    if (!isOpen) {
      return
    }
    for (const id of FEATURE_WALL_WORKFLOW_IDS) {
      if (currentProgress.workflowDone[id] && !completedWorkflows.has(id)) {
        markWorkflowCompleted(id)
      }
    }
    for (const id of FEATURE_WALL_AGENT_STEP_IDS) {
      if (currentProgress.agentStepDone[id] && !completedAgentSteps.has(id)) {
        markAgentStepCompleted(id)
      }
    }
    for (const id of FEATURE_WALL_WORKBENCH_STEP_IDS) {
      if (currentProgress.workbenchStepDone[id] && !completedWorkbenchSteps.has(id)) {
        markWorkbenchStepCompleted(id)
      }
    }
    for (const id of FEATURE_WALL_REVIEW_STEP_IDS) {
      if (currentProgress.reviewStepDone[id] && !completedReviewSteps.has(id)) {
        markReviewStepCompleted(id)
      }
    }
  }, [
    completedAgentSteps,
    completedReviewSteps,
    completedWorkbenchSteps,
    completedWorkflows,
    currentProgress,
    isOpen,
    markAgentStepCompleted,
    markReviewStepCompleted,
    markWorkbenchStepCompleted,
    markWorkflowCompleted
  ])

  const progress = useMemo(
    () =>
      getFeatureWallCompletionProgress({
        ...inputs,
        completedWorkflows,
        completedAgentSteps,
        completedWorkbenchSteps,
        completedReviewSteps
      }),
    [inputs, completedWorkflows, completedAgentSteps, completedWorkbenchSteps, completedReviewSteps]
  )

  return {
    ...progress,
    markWorkflowVisited: useRecordVisit(
      markWorkflowVisited,
      sessionDepth.markWorkflowVisitedForSession
    ),
    markAgentStepVisited: useRecordVisit(
      markAgentStepVisited,
      sessionDepth.markAgentStepVisitedForSession
    ),
    markWorkbenchStepVisited: useRecordVisit(
      markWorkbenchStepVisited,
      sessionDepth.markWorkbenchStepVisitedForSession
    ),
    markReviewStepVisited: useRecordVisit(
      markReviewStepVisited,
      sessionDepth.markReviewStepVisitedForSession
    ),
    refreshUsageAccountState,
    getTourDepthSummary: sessionDepth.getTourDepthSummary
  }
}

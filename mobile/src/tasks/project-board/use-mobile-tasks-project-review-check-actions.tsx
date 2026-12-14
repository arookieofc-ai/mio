import type { ProjectMetadataActionsModel } from './use-mobile-tasks-project-metadata-actions'
import { useCallback } from 'react'
import type { GitHubDetailFile } from '../mobile-tasks-provider-detail-types'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'
import { projectRowGitHubRepository } from '../item-detail/mobile-tasks-item-mapping'
import { splitReviewerList } from '../item-detail/mobile-tasks-reviewer-linear'
import { mergeGitHubReviewerRequests } from '../hosted-review/mobile-task-reviewer-request-merge'
import {
  githubPullRequestChecksRead,
  githubPullRequestChecksRerun,
  githubPullRequestFileViewedWrite,
  githubReviewerRequest
} from '../item-detail/mobile-task-item-state-operations'

export function useMobileTasksProjectReviewCheckActions(model: ProjectMetadataActionsModel) {
  const {
    activeGitHubProjectHost,
    client,
    findProjectRowRepo,
    projectMutating,
    projectReviewersDraft,
    projectRowDetail,
    setProjectMutating,
    setProjectReviewersDraft,
    setProjectRowDetail,
    setProjectRowDetailError,
    setProjectRowDetailRefreshSeq
  } = model
  const requestProjectGitHubReviewers = useCallback(
    async (row: GitHubProjectRow, logins?: string[]): Promise<void> => {
      const repo = findProjectRowRepo(row)
      if (!client || projectMutating || row.itemType !== 'PULL_REQUEST' || !repo) {
        return
      }
      const reviewers = logins ?? splitReviewerList(projectReviewersDraft)
      if (reviewers.length === 0 || !row.content.number) {
        return
      }
      setProjectMutating(true)
      setProjectRowDetailError('')
      try {
        const reply = await githubReviewerRequest.request(
          client,
          {
            repo: `id:${repo.id}`,
            prNumber: row.content.number,
            prRepo: projectRowGitHubRepository(row, activeGitHubProjectHost),
            reviewers
          },
          { timeoutMs: 30_000 }
        )
        const result = githubReviewerRequest.interpret(reply)
        if (result.ok === false) {
          throw new Error(result.error ?? 'Failed to request reviewers')
        }
        const nextReviewRequests = mergeGitHubReviewerRequests(
          projectRowDetail?.provider === 'github' ? projectRowDetail.reviewRequests : [],
          reviewers
        )
        setProjectRowDetail((current) =>
          current?.provider === 'github'
            ? { ...current, reviewRequests: nextReviewRequests }
            : current
        )
        if (!logins) {
          setProjectReviewersDraft('')
        }
      } catch (err) {
        setProjectRowDetailError(err instanceof Error ? err.message : 'Failed to request reviewers')
      } finally {
        setProjectMutating(false)
      }
    },
    [
      activeGitHubProjectHost,
      client,
      findProjectRowRepo,
      projectMutating,
      projectReviewersDraft,
      projectRowDetail
    ]
  )

  const runProjectGitHubCheckAction = useCallback(
    async (row: GitHubProjectRow, rerun?: { failedOnly: boolean }): Promise<void> => {
      const repo = findProjectRowRepo(row)
      if (
        !client ||
        projectMutating ||
        row.itemType !== 'PULL_REQUEST' ||
        !repo ||
        !row.content.number
      ) {
        return
      }
      setProjectMutating(true)
      setProjectRowDetailError('')
      const failure = rerun ? 'Failed to rerun checks' : 'Failed to refresh checks'
      try {
        const target = {
          repo: `id:${repo.id}`,
          prNumber: row.content.number,
          prRepo: projectRowGitHubRepository(row, activeGitHubProjectHost),
          headSha: projectRowDetail?.provider === 'github' ? projectRowDetail.headSha : undefined
        }
        if (rerun) {
          const reply = await githubPullRequestChecksRerun.request(
            client,
            { ...target, failedOnly: rerun.failedOnly },
            { timeoutMs: 60_000 }
          )
          const result = githubPullRequestChecksRerun.interpret(reply)
          if (result.ok === false) {
            throw new Error(result.error ?? failure)
          }
          setProjectRowDetailRefreshSeq((current) => current + 1)
          return
        }
        const reply = await githubPullRequestChecksRead.request(
          client,
          { ...target, noCache: true },
          { timeoutMs: 30_000 }
        )
        const checks = githubPullRequestChecksRead.interpret(reply)
        setProjectRowDetail((current) =>
          current?.provider === 'github' ? { ...current, checks } : current
        )
      } catch (err) {
        setProjectRowDetailError(err instanceof Error ? err.message : failure)
      } finally {
        setProjectMutating(false)
      }
    },
    [activeGitHubProjectHost, client, findProjectRowRepo, projectMutating, projectRowDetail]
  )

  const refreshProjectGitHubChecks = useCallback(
    (row: GitHubProjectRow) => runProjectGitHubCheckAction(row),
    [runProjectGitHubCheckAction]
  )
  const rerunProjectGitHubChecks = useCallback(
    (row: GitHubProjectRow, failedOnly: boolean) =>
      runProjectGitHubCheckAction(row, { failedOnly }),
    [runProjectGitHubCheckAction]
  )

  const toggleProjectGitHubFileViewed = useCallback(
    async (row: GitHubProjectRow, file: GitHubDetailFile): Promise<void> => {
      const repo = findProjectRowRepo(row)
      if (!client || projectMutating || row.itemType !== 'PULL_REQUEST' || !repo) {
        return
      }
      if (projectRowDetail?.provider !== 'github' || !projectRowDetail.pullRequestId) {
        setProjectRowDetailError('Unable to sync viewed state for this pull request.')
        return
      }
      const viewed = file.viewerViewedState !== 'VIEWED'
      setProjectMutating(true)
      setProjectRowDetailError('')
      try {
        const reply = await githubPullRequestFileViewedWrite.request(
          client,
          {
            repo: `id:${repo.id}`,
            prRepo: projectRowGitHubRepository(row, activeGitHubProjectHost),
            pullRequestId: projectRowDetail.pullRequestId,
            path: file.path,
            viewed
          },
          { timeoutMs: 30_000 }
        )
        if (githubPullRequestFileViewedWrite.interpret(reply) !== true) {
          throw new Error('Failed to sync viewed state with GitHub.')
        }
        setProjectRowDetail((current) =>
          current?.provider === 'github'
            ? {
                ...current,
                files: current.files.map((candidate) =>
                  candidate.path === file.path
                    ? { ...candidate, viewerViewedState: viewed ? 'VIEWED' : 'UNVIEWED' }
                    : candidate
                )
              }
            : current
        )
      } catch (err) {
        setProjectRowDetailError(
          err instanceof Error ? err.message : 'Failed to update viewed state'
        )
      } finally {
        setProjectMutating(false)
      }
    },
    [activeGitHubProjectHost, client, findProjectRowRepo, projectMutating, projectRowDetail]
  )
  return {
    ...model,
    requestProjectGitHubReviewers,
    refreshProjectGitHubChecks,
    rerunProjectGitHubChecks,
    toggleProjectGitHubFileViewed
  }
}

export type ProjectReviewCheckActionsModel = ReturnType<
  typeof useMobileTasksProjectReviewCheckActions
>

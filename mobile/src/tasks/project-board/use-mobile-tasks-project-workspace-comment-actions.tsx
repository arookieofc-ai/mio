import { translate } from '../../i18n/mobile-i18n'
import type { WorkspaceCreateActionsModel } from '../workspace-creation/use-mobile-tasks-workspace-create-actions'
import { useCallback } from 'react'
import type { DetailComment, GitHubWorkItem } from '../mobile-tasks-provider-detail-types'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'
import {
  englishStatusFallback,
  projectRowStatusLabel,
  projectRowType,
  splitRepositorySlug
} from '../item-detail/mobile-tasks-item-mapping'
import { runProjectBoardMutation } from '../item-detail/mobile-task-github-actions'
import {
  githubProjectCommentUpdate,
  githubProjectCommentWrite,
  githubProjectIssueUpdate,
  githubProjectPullRequestUpdate
} from './mobile-task-project-board-operations'
import {
  patchProjectRow,
  projectRowTaskItem,
  useProjectBoardTaskSync
} from './use-project-board-task-sync'

export function useMobileTasksProjectWorkspaceCommentActions(model: WorkspaceCreateActionsModel) {
  const {
    activeGitHubProjectHost,
    client,
    findProjectRowRepo,
    isProjectRowOpen,
    openWorkspaceCreate,
    patchOpenProjectRowDetail,
    projectCommentDraft,
    projectEditingCommentDraft,
    projectMutating,
    setError,
    setGithubProjectTable,
    setProjectCommentDraft,
    setProjectEditingCommentDraft,
    setProjectEditingCommentId,
    setProjectRepoNotInMio,
    setProjectRowDetailError,
    setProjectRowItem,
    tasksSupported
  } = model
  const captureProjectBoardTaskSync = useProjectBoardTaskSync(model)
  const createWorkspaceFromProjectRow = useCallback(
    async (row: GitHubProjectRow, githubHost?: string): Promise<void> => {
      if (!tasksSupported) {
        return
      }
      const kind = projectRowType(row)
      const repo = findProjectRowRepo(row, githubHost)
      if (!kind || !row.content.number || !row.content.url) {
        setError(
          translate(
            'tasks.projectBoard.addRepoBeforeCreateWorkspace',
            'Add the project item repository to Mio before creating a workspace.'
          )
        )
        return
      }
      if (!repo) {
        const slug = splitRepositorySlug(row.content.repository)
        setProjectRepoNotInMio({
          owner: slug?.owner ?? 'Unknown',
          repo: slug?.repo ?? row.content.repository ?? 'repository',
          url: row.content.url ?? null,
          ...(slug ? { row, githubHost: githubHost ?? activeGitHubProjectHost } : {})
        })
        return
      }
      const state: GitHubWorkItem['state'] =
        row.content.state === 'MERGED'
          ? 'merged'
          : row.content.state === 'CLOSED'
            ? 'closed'
            : row.content.isDraft
              ? 'draft'
              : 'open'
      const source: GitHubWorkItem = {
        id: row.id,
        type: kind,
        number: row.content.number,
        title: row.content.title,
        state,
        url: row.content.url,
        labels: row.content.labels.map((label) => label.name),
        updatedAt: row.updatedAt,
        author: null,
        repoId: repo.id,
        repoName: repo.displayName
      }
      openWorkspaceCreate({
        key: `github-project:${row.id}`,
        provider: 'github',
        title: row.content.title,
        subtitle: `${repo.displayName} #${row.content.number}`,
        status: projectRowStatusLabel(row, englishStatusFallback),
        updatedAt: row.updatedAt,
        source
      })
    },
    [findProjectRowRepo, openWorkspaceCreate, tasksSupported]
  )

  const mutateProjectRowIssueOrPr = useCallback(
    async (
      row: GitHubProjectRow,
      updates: { title?: string; body?: string; state?: 'open' | 'closed' }
    ): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const type = projectRowType(row)
      const slug = splitRepositorySlug(row.content.repository)
      if (!type || !slug || !row.content.number) {
        setProjectRowDetailError(
          translate(
            'tasks.projectBoard.itemNotEditableOnMobile',
            'This project item cannot be edited from mobile.'
          )
        )
        return
      }
      const syncTaskLists = captureProjectBoardTaskSync()
      await runProjectBoardMutation(
        model,
        row,
        () => translate('tasks.projectBoard.updateItemFailed', 'Failed to update item'),
        async () => {
          // Keep host selection on each typed provider send; source checks verify Project calls route to their owning host.
          const updated =
            type === 'issue'
              ? githubProjectIssueUpdate.interpret(
                  await githubProjectIssueUpdate.request(
                    client,
                    {
                      owner: slug.owner,
                      repo: slug.repo,
                      host: activeGitHubProjectHost,
                      number: row.content.number!,
                      updates
                    },
                    { timeoutMs: 30_000 }
                  )
                )
              : githubProjectPullRequestUpdate.interpret(
                  await githubProjectPullRequestUpdate.request(
                    client,
                    {
                      owner: slug.owner,
                      repo: slug.repo,
                      host: activeGitHubProjectHost,
                      number: row.content.number!,
                      updates
                    },
                    { timeoutMs: 30_000 }
                  )
                )
          if (updated.ok === false) {
            throw new Error(
              updated.error?.message ??
                translate(
                  'tasks.projectBoard.updateGitHubItemFailed',
                  'Failed to update GitHub item'
                )
            )
          }
          const priorState = row.content.state?.toUpperCase()
          const stateChanged =
            (updates.state === 'closed' && priorState !== 'CLOSED' && priorState !== 'MERGED') ||
            (updates.state === 'open' && priorState === 'CLOSED')
          const task = projectRowTaskItem(
            row,
            findProjectRowRepo(row, activeGitHubProjectHost),
            type,
            activeGitHubProjectHost
          )
          syncTaskLists(stateChanged ? { removed: task, mutatedItem: task } : { mutatedItem: task })
          patchProjectRow(row, setProjectRowItem, setGithubProjectTable, (current) => ({
            ...current,
            content: {
              ...current.content,
              ...(updates.title !== undefined ? { title: updates.title } : {}),
              ...(updates.body !== undefined ? { body: updates.body } : {}),
              ...(updates.state !== undefined
                ? { state: updates.state === 'closed' ? 'CLOSED' : 'OPEN' }
                : {})
            }
          }))
          if (updates.body !== undefined) {
            patchOpenProjectRowDetail(row, (detail) => ({ ...detail, body: updates.body ?? '' }))
          }
        },
        { clearError: false }
      )
    },
    [
      activeGitHubProjectHost,
      captureProjectBoardTaskSync,
      client,
      findProjectRowRepo,
      projectMutating
    ]
  )

  const addProjectRowComment = useCallback(
    async (row: GitHubProjectRow): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const slug = splitRepositorySlug(row.content.repository)
      const body = projectCommentDraft.trim()
      if (!slug || !row.content.number || !body) {
        return
      }
      const fallbackError = () =>
        translate('tasks.itemActions.addCommentFailed', 'Failed to add comment')
      await runProjectBoardMutation(model, row, fallbackError, async () => {
        const reply = await githubProjectCommentWrite.request(
          client,
          {
            owner: slug.owner,
            repo: slug.repo,
            host: activeGitHubProjectHost,
            number: row.content.number!,
            body
          },
          { timeoutMs: 30_000 }
        )
        const result = githubProjectCommentWrite.interpret(reply)
        if (!result.ok) {
          throw new Error(result.error?.message ?? fallbackError())
        }
        setProjectCommentDraft('')
        if (result.comment) {
          patchOpenProjectRowDetail(row, (detail) => ({
            ...detail,
            // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the schema requires the comment's `id` and types its body/author/createdAt; the thread renderer owns the rest of the record, and the recorded reply carries `id` as a NUMBER, which DetailComment permits and a narrower requirement would refuse.
            comments: [...detail.comments, result.comment as DetailComment]
          }))
        }
      })
    },
    [activeGitHubProjectHost, client, projectCommentDraft, projectMutating, setProjectCommentDraft]
  )

  const updateProjectRowComment = useCallback(
    async (row: GitHubProjectRow, comment: DetailComment): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const slug = splitRepositorySlug(row.content.repository)
      const commentId = Number(comment.id)
      const body = projectEditingCommentDraft.trim()
      if (!slug || !Number.isInteger(commentId) || commentId <= 0 || !body) {
        setProjectRowDetailError(
          translate(
            'tasks.projectBoard.commentNotEditableOnMobile',
            'This project comment cannot be edited from mobile.'
          )
        )
        return
      }
      const fallbackError = () =>
        translate('tasks.projectBoard.editCommentFailed', 'Failed to edit comment')
      await runProjectBoardMutation(model, row, fallbackError, async () => {
        const reply = await githubProjectCommentUpdate.request(
          client,
          {
            owner: slug.owner,
            repo: slug.repo,
            host: activeGitHubProjectHost,
            commentId,
            body
          },
          { timeoutMs: 30_000 }
        )
        const result = githubProjectCommentUpdate.interpret(reply)
        if (result.ok === false) {
          throw new Error(
            typeof result.error === 'string'
              ? result.error
              : (result.error?.message ?? fallbackError())
          )
        }
        patchOpenProjectRowDetail(row, (detail) => ({
          ...detail,
          comments: detail.comments.map((candidate) =>
            Number(candidate.id) === commentId ? { ...candidate, body } : candidate
          )
        }))
        if (isProjectRowOpen(row)) {
          setProjectEditingCommentId(null)
          setProjectEditingCommentDraft('')
        }
      })
    },
    [activeGitHubProjectHost, client, projectEditingCommentDraft, projectMutating]
  )
  return {
    ...model,
    createWorkspaceFromProjectRow,
    mutateProjectRowIssueOrPr,
    addProjectRowComment,
    updateProjectRowComment
  }
}

export type ProjectWorkspaceCommentActionsModel = ReturnType<
  typeof useMobileTasksProjectWorkspaceCommentActions
>

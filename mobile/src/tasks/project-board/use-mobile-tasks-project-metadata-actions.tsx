import {
  updateMetadataValues,
  type TaskAssignmentUpdates
} from '../item-detail/task-metadata-patch'
import { translate } from '../../i18n/mobile-i18n'
import type { ProjectThreadReplyActionsModel } from './use-mobile-tasks-project-thread-reply-actions'
import { useCallback } from 'react'
import type {
  GitHubIssueType,
  GitHubProjectField,
  GitHubProjectFieldMutationValue,
  GitHubProjectRow
} from '../mobile-tasks-view-state-types'
import { optimisticProjectFieldValue } from './mobile-tasks-project-fields'
import { projectRowType, splitRepositorySlug } from '../item-detail/mobile-tasks-item-mapping'
import { runProjectBoardMutation } from '../item-detail/mobile-task-github-actions'
import {
  githubProjectFieldClear,
  githubProjectFieldUpdate,
  githubProjectIssueTypeUpdate,
  githubProjectIssueUpdate
} from './mobile-task-project-board-operations'
import {
  patchProjectRow,
  projectRowTaskItem,
  useProjectBoardTaskSync
} from './use-project-board-task-sync'

export function useMobileTasksProjectMetadataActions(model: ProjectThreadReplyActionsModel) {
  const {
    activeGitHubProjectHost,
    client,
    findProjectRowRepo,
    githubProjectTable,
    isProjectRowOpen,
    patchOpenProjectRowDetail,
    projectMutating,
    setGithubProjectTable,
    setProjectFieldDrafts,
    setProjectRowDetailError,
    setProjectRowItem
  } = model
  const captureProjectBoardTaskSync = useProjectBoardTaskSync(model)
  const mutateProjectRowMetadata = useCallback(
    async (row: GitHubProjectRow, updates: TaskAssignmentUpdates): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const slug = splitRepositorySlug(row.content.repository)
      if (!slug || !row.content.number) {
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
          const reply = await githubProjectIssueUpdate.request(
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
          const result = githubProjectIssueUpdate.interpret(reply)
          if (result.ok === false) {
            throw new Error(
              result.error?.message ??
                translate(
                  'tasks.projectBoard.updateGitHubItemFailed',
                  'Failed to update GitHub item'
                )
            )
          }
          const type = projectRowType(row)
          const mutatedItem = type
            ? projectRowTaskItem(
                row,
                findProjectRowRepo(row, activeGitHubProjectHost),
                type,
                activeGitHubProjectHost
              )
            : undefined
          syncTaskLists(mutatedItem ? { mutatedItem } : undefined)
          const applyContentUpdate = (candidate: GitHubProjectRow): GitHubProjectRow => {
            const labels = new Map(candidate.content.labels.map((label) => [label.name, label]))
            for (const label of updates.addLabels ?? []) {
              if (!labels.has(label)) {
                labels.set(label, { name: label, color: '808080' })
              }
            }
            for (const label of updates.removeLabels ?? []) {
              labels.delete(label)
            }
            const assignees = new Map(
              candidate.content.assignees.map((assignee) => [assignee.login, assignee])
            )
            for (const login of updates.addAssignees ?? []) {
              if (!assignees.has(login)) {
                assignees.set(login, { login, name: null })
              }
            }
            for (const login of updates.removeAssignees ?? []) {
              assignees.delete(login)
            }
            return {
              ...candidate,
              content: {
                ...candidate.content,
                labels: [...labels.values()],
                assignees: [...assignees.values()]
              }
            }
          }
          patchProjectRow(row, setProjectRowItem, setGithubProjectTable, applyContentUpdate)
          patchOpenProjectRowDetail(row, (detail) => ({
            ...detail,
            labels: updateMetadataValues(detail.labels, updates.removeLabels, updates.addLabels),
            assignees: updateMetadataValues(
              detail.assignees,
              updates.removeAssignees,
              updates.addAssignees
            )
          }))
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

  const mutateProjectRowField = useCallback(
    async (
      row: GitHubProjectRow,
      field: GitHubProjectField,
      value: GitHubProjectFieldMutationValue | null
    ): Promise<void> => {
      if (!client || !githubProjectTable || projectMutating) {
        return
      }
      const fallbackError = () =>
        translate('tasks.projectBoard.updateProjectFieldFailed', 'Failed to update project field')
      await runProjectBoardMutation(
        model,
        row,
        fallbackError,
        async () => {
          const written =
            value === null
              ? githubProjectFieldClear.interpret(
                  await githubProjectFieldClear.request(
                    client,
                    {
                      projectId: githubProjectTable.project.id,
                      host: activeGitHubProjectHost,
                      itemId: row.id,
                      fieldId: field.id
                    },
                    { timeoutMs: 30_000 }
                  )
                )
              : githubProjectFieldUpdate.interpret(
                  await githubProjectFieldUpdate.request(
                    client,
                    {
                      projectId: githubProjectTable.project.id,
                      host: activeGitHubProjectHost,
                      itemId: row.id,
                      fieldId: field.id,
                      value
                    },
                    { timeoutMs: 30_000 }
                  )
                )
          if (written.ok === false) {
            throw new Error(written.error?.message ?? fallbackError())
          }
          const patchRow = (candidate: GitHubProjectRow): GitHubProjectRow => {
            const fieldValuesByFieldId = { ...candidate.fieldValuesByFieldId }
            if (value === null) {
              delete fieldValuesByFieldId[field.id]
            } else {
              fieldValuesByFieldId[field.id] = optimisticProjectFieldValue(field, value)
            }
            return { ...candidate, fieldValuesByFieldId }
          }
          patchProjectRow(row, setProjectRowItem, setGithubProjectTable, patchRow)
          if (value === null && isProjectRowOpen(row)) {
            setProjectFieldDrafts((current) => ({ ...current, [field.id]: '' }))
          }
        },
        { clearError: false }
      )
    },
    [activeGitHubProjectHost, client, githubProjectTable, projectMutating]
  )

  const mutateProjectRowIssueType = useCallback(
    async (row: GitHubProjectRow, issueType: GitHubIssueType | null): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const slug = splitRepositorySlug(row.content.repository)
      if (row.itemType !== 'ISSUE' || !slug || !row.content.number) {
        setProjectRowDetailError(
          translate(
            'tasks.projectBoard.issueTypeNotEditableOnMobile',
            'This project issue type cannot be edited from mobile.'
          )
        )
        return
      }
      const fallbackError = () =>
        translate('tasks.projectBoard.updateIssueTypeFailed', 'Failed to update issue type')
      await runProjectBoardMutation(
        model,
        row,
        fallbackError,
        async () => {
          const reply = await githubProjectIssueTypeUpdate.request(
            client,
            {
              owner: slug.owner,
              repo: slug.repo,
              host: activeGitHubProjectHost,
              number: row.content.number!,
              issueTypeId: issueType?.id ?? null
            },
            { timeoutMs: 30_000 }
          )
          const result = githubProjectIssueTypeUpdate.interpret(reply)
          if (result.ok === false) {
            throw new Error(result.error?.message ?? fallbackError())
          }
          patchProjectRow(row, setProjectRowItem, setGithubProjectTable, (candidate) => ({
            ...candidate,
            content: { ...candidate.content, issueType }
          }))
        },
        { clearError: false }
      )
    },
    [activeGitHubProjectHost, client, projectMutating]
  )
  return {
    ...model,
    mutateProjectRowMetadata,
    mutateProjectRowField,
    mutateProjectRowIssueType
  }
}

export type ProjectMetadataActionsModel = ReturnType<typeof useMobileTasksProjectMetadataActions>

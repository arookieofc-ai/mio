import type {
  ActionableTaskItem,
  HostedReviewItem,
  TaskItem
} from '../mobile-tasks-project-workspace-types'
import type { DetailPayload } from '../mobile-tasks-provider-detail-types'
import { githubTaskKey, sameGitHubTask } from './github-task-identity'

export type TaskAssignmentUpdates = {
  addLabels?: string[]
  removeLabels?: string[]
  addAssignees?: string[]
  removeAssignees?: string[]
}

export type TaskMetadataUpdates = TaskAssignmentUpdates & { title?: string; body?: string }

export function updateMetadataValues(values: string[], remove?: string[], add?: string[]) {
  return [...new Set([...values.filter((value) => !remove?.includes(value)), ...(add ?? [])])]
}

export function taskMetadataPatch(
  item: HostedReviewItem,
  detail: DetailPayload | null,
  updates: TaskMetadataUpdates
) {
  const matching = detail?.provider === item.provider ? detail : undefined
  const labels = updateMetadataValues(
    matching?.labels ?? item.source.labels,
    updates.removeLabels,
    updates.addLabels
  )
  const assignees =
    matching &&
    updateMetadataValues(matching.assignees, updates.removeAssignees, updates.addAssignees)
  const title = updates.title?.trim()
  const rename = title ? { title } : {}

  function patchItem(current: ActionableTaskItem | null): ActionableTaskItem | null
  function patchItem(current: TaskItem): TaskItem
  function patchItem(current: TaskItem | null): TaskItem | null {
    if (item.provider === 'github' && sameGitHubTask(current, item)) {
      return { ...current, ...rename, source: { ...current.source, ...rename, labels } }
    }
    if (
      item.provider === 'gitlab' &&
      current?.provider === 'gitlab' &&
      current.source.id === item.source.id
    ) {
      return { ...current, ...rename, source: { ...current.source, ...rename, labels } }
    }
    return current
  }

  function patchDetail(current: DetailPayload | null): DetailPayload | null {
    if (current?.provider !== item.provider) {
      return current
    }
    if (
      item.provider === 'github' &&
      (current.provider !== 'github' || current.targetKey !== githubTaskKey(item.source))
    ) {
      return current
    }
    return {
      ...current,
      labels,
      ...(updates.body !== undefined ? { body: updates.body } : {}),
      ...(assignees ? { assignees } : {})
    }
  }

  return { patchItem, patchDetail }
}

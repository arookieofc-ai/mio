import { taskProviderFailure } from '../../../shared/work-items/task-provider-failure'
import { runLinearMutation } from '../requests/linear-mutation'
import type { LinearClient } from '@linear/sdk'
import type { LinearIssueUpdate } from '../../../shared/work-items/issue-mutation-types'
import {
  LinearWriteFailure,
  confirmCreatedLinearWrite,
  confirmLinearWrite,
  readIssueWriteRecord,
  requireLinearWriteEntry,
  runLinearWrite,
  type LinearIssueWriteRecord
} from './linear-issue-write-support'

export async function createIssue(
  teamId: string,
  title: string,
  description?: string,
  workspaceId?: string | null,
  options?: {
    id?: string
    parentId?: string
    projectId?: string | null
    stateId?: string
    priority?: number
    estimate?: number | null
    dueDate?: string | null
    assigneeId?: string | null
    labelIds?: string[]
  }
): Promise<
  | { ok: true; id: string; identifier: string; title: string; url: string }
  | { ok: false; error: string }
> {
  return runLinearMutation(workspaceId, async (entry) => {
    const result = await entry.client.createIssue({
      ...(options?.id ? { id: options.id } : {}),
      teamId,
      title,
      ...(description ? { description } : {}),
      ...(options?.parentId ? { parentId: options.parentId } : {}),
      ...(options?.projectId ? { projectId: options.projectId } : {}),
      ...(options?.stateId ? { stateId: options.stateId } : {}),
      ...(options?.priority !== undefined ? { priority: options.priority } : {}),
      ...(options?.estimate !== undefined ? { estimate: options.estimate } : {}),
      ...(options?.dueDate !== undefined ? { dueDate: options.dueDate } : {}),
      ...(options?.assigneeId ? { assigneeId: options.assigneeId } : {}),
      ...(options?.labelIds ? { labelIds: options.labelIds } : {})
    })
    if (!result.success) {
      return taskProviderFailure('linear.createFailed', 'Linear create failed')
    }
    const issue = await result.issue
    if (!issue) {
      return taskProviderFailure(
        'linear.createdButUnavailable',
        'Issue was created but could not be retrieved'
      )
    }
    return {
      ok: true,
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      url: issue.url
    }
  })
}

export async function createIssueForAgent(
  teamId: string,
  title: string,
  description: string | undefined,
  workspaceId: string,
  options: {
    id: string
    parentId?: string | null
    projectId?: string | null
    stateId?: string
    assigneeId?: string | null
    priority?: number
    estimate?: number | null
    dueDate?: string | null
    labelIds?: string[]
    signal?: AbortSignal
    beforeInvoke?: () => void
  }
): Promise<LinearIssueWriteRecord> {
  const entry = await requireLinearWriteEntry(workspaceId)

  return runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.createIssue({
        id: options.id,
        teamId,
        title,
        ...(description ? { description } : {}),
        ...(options.parentId ? { parentId: options.parentId } : {}),
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.stateId ? { stateId: options.stateId } : {}),
        ...(options.assigneeId !== undefined ? { assigneeId: options.assigneeId } : {}),
        ...(options.priority !== undefined ? { priority: options.priority } : {}),
        ...(options.estimate !== undefined ? { estimate: options.estimate } : {}),
        ...(options.dueDate !== undefined ? { dueDate: options.dueDate } : {}),
        ...(options.labelIds !== undefined ? { labelIds: options.labelIds } : {})
      })
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Linear create failed')
      }
      options.signal?.throwIfAborted()
      return confirmCreatedLinearWrite(
        'Issue was created but could not be retrieved',
        async () => result.issue,
        (id) => getCreatedIssueRecord(id, client, options.signal)
      )
    },
    options.beforeInvoke
  )
}

async function getCreatedIssueRecord(
  issueId: string,
  client: LinearClient,
  signal?: AbortSignal
): Promise<LinearIssueWriteRecord> {
  const record = await readIssueWriteRecord(client, issueId, signal)
  if (!record) {
    throw new LinearWriteFailure('unconfirmed', 'Issue was created but could not be retrieved')
  }
  return record
}

// Preserve each caller's field order when serializing the update.
function updatePayload(
  updates: LinearIssueUpdate,
  numericFields: ['estimate', 'priority'] | ['priority', 'estimate']
): Record<string, unknown> {
  // labelIds replaces the full set; concurrent label edits between caller read and write can be lost.
  const fields = [
    'stateId',
    'title',
    'description',
    'assigneeId',
    ...numericFields,
    'dueDate',
    'labelIds',
    'projectId',
    'parentId'
  ] as const
  const payload: Record<string, unknown> = {}
  for (const field of fields) {
    if (updates[field] !== undefined) {
      payload[field] = updates[field]
    }
  }
  return payload
}

export async function updateIssue(
  id: string,
  updates: LinearIssueUpdate,
  workspaceId?: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  return runLinearMutation(workspaceId, async (entry) => {
    const result = await entry.client.updateIssue(
      id,
      updatePayload(updates, ['estimate', 'priority'])
    )
    if (!result.success) {
      return taskProviderFailure('linear.updateFailed', 'Linear update failed')
    }
    return { ok: true }
  })
}

export async function updateIssueForAgent(
  id: string,
  updates: LinearIssueUpdate,
  workspaceId: string,
  options: { signal?: AbortSignal; beforeInvoke?: () => void } = {}
): Promise<LinearIssueWriteRecord> {
  const entry = await requireLinearWriteEntry(workspaceId)

  return runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.updateIssue(id, updatePayload(updates, ['priority', 'estimate']))
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Linear update failed')
      }
      return confirmLinearWrite('Issue was updated but could not be retrieved', () =>
        getCreatedIssueRecord(id, client, options.signal)
      )
    },
    options.beforeInvoke
  )
}

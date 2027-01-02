import type { LinearApi } from '../../../../shared/desktop-api/api/work-items/linear-api'
import type { LinearIssueUpdate } from '../../../../shared/work-items/issue-mutation-types'
import type { LinearComment, LinearIssue } from '../../../../shared/linear/issue-types'
import {
  getLinearRuntimeTarget,
  requestLinear,
  type LinearCommentResult,
  type LinearCreateIssueResult,
  type LinearMutationResult
} from './runtime-linear-client'
import type { RowLessSource as RuntimeLinearSettings } from '../hosts/selection/default-creation-host'

export async function linearCreateIssue(
  settings: RuntimeLinearSettings,
  args: Parameters<LinearApi['createIssue']>[0]
): Promise<LinearCreateIssueResult> {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, 'createIssue', args)
}

export async function linearCreateSubIssue(
  settings: RuntimeLinearSettings,
  args: {
    parentIssueId: string
    teamId: string
    title: string
    description?: string
    workspaceId?: string
    projectId?: string | null
  }
): Promise<LinearCreateIssueResult> {
  return linearCreateIssue(settings, args)
}

export async function linearGetIssue(
  settings: RuntimeLinearSettings,
  id: string,
  workspaceId?: string | null
): Promise<LinearIssue | null> {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, 'getIssue', { id, workspaceId: workspaceId ?? undefined })
}

export async function linearUpdateIssue(
  settings: RuntimeLinearSettings,
  id: string,
  updates: LinearIssueUpdate,
  workspaceId?: string | null
): Promise<LinearMutationResult> {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, 'updateIssue', {
    id,
    updates,
    workspaceId: workspaceId ?? undefined
  })
}

export async function linearAddIssueComment(
  settings: RuntimeLinearSettings,
  issueId: string,
  body: string,
  workspaceId?: string | null
): Promise<LinearCommentResult> {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, 'addIssueComment', {
    issueId,
    body,
    workspaceId: workspaceId ?? undefined
  })
}

export async function linearIssueComments(
  settings: RuntimeLinearSettings,
  issueId: string,
  workspaceId?: string | null
): Promise<LinearComment[]> {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, 'issueComments', { issueId, workspaceId: workspaceId ?? undefined })
}

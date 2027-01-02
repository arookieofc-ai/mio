import type { LinearApi } from '../../../../shared/desktop-api/api/work-items/linear-api'
import type { LinearIssue } from '../../../../shared/linear/issue-types'
import type {
  LinearCustomViewModel,
  LinearCustomViewSummary,
  LinearProjectDetail,
  LinearProjectSummary
} from '../../../../shared/linear/project-types'
import type {
  LinearCollectionResult,
  LinearLabel,
  LinearMember,
  LinearTeam,
  LinearWorkflowState,
  LinearWorkspaceSelection
} from '../../../../shared/linear/workspace-types'
import { isRuntimeProviderSearchQueryWithinLimit } from '../issue-search/runtime-provider-search-bounds'
import {
  getLinearRuntimeTarget,
  requestLinear,
  type LinearRequestMethod,
  linearReadForce,
  type LinearCreateProjectResult,
  type LinearReadOptions
} from './runtime-linear-client'
import type { RowLessSource as RuntimeLinearSettings } from '../hosts/selection/default-creation-host'

function runLinearRequest<M extends LinearRequestMethod>(
  settings: RuntimeLinearSettings,
  method: M,
  params: Parameters<LinearApi[M]>[0],
  localOverride?: LinearApi[M]
) {
  const target = getLinearRuntimeTarget(settings)
  return requestLinear(target, method, params, localOverride)
}

export async function linearListTeams(
  settings: RuntimeLinearSettings,
  workspaceId?: LinearWorkspaceSelection | null
): Promise<LinearTeam[]> {
  const params = workspaceId ? { workspaceId } : undefined
  return runLinearRequest(settings, 'listTeams', params)
}

export async function linearListProjects(
  settings: RuntimeLinearSettings,
  query?: string,
  limit?: number,
  workspaceId?: LinearWorkspaceSelection | null,
  options?: LinearReadOptions
): Promise<LinearCollectionResult<LinearProjectSummary>> {
  if (!isRuntimeProviderSearchQueryWithinLimit(query)) {
    return { items: [] }
  }
  const params = {
    query,
    limit,
    workspaceId: workspaceId ?? undefined,
    ...linearReadForce(options)
  }
  return runLinearRequest(settings, 'listProjects', params, async () =>
    typeof window.api.linear.listProjects === 'function'
      ? window.api.linear.listProjects(params)
      : { items: [] }
  )
}

export async function linearCreateProject(
  settings: RuntimeLinearSettings,
  args: Parameters<LinearApi['createProject']>[0]
): Promise<LinearCreateProjectResult> {
  return runLinearRequest(settings, 'createProject', args)
}

export async function linearGetProject(
  settings: RuntimeLinearSettings,
  id: string,
  workspaceId: string,
  options?: LinearReadOptions
): Promise<LinearProjectDetail | null> {
  const params = { id, workspaceId, ...linearReadForce(options) }
  return runLinearRequest(settings, 'getProject', params)
}

export async function linearListProjectIssues(
  settings: RuntimeLinearSettings,
  projectId: string,
  limit: number | undefined,
  workspaceId: string,
  options?: LinearReadOptions
): Promise<LinearCollectionResult<LinearIssue>> {
  const params = { projectId, limit, workspaceId, ...linearReadForce(options) }
  return runLinearRequest(settings, 'listProjectIssues', params)
}

export async function linearListCustomViews(
  settings: RuntimeLinearSettings,
  model: LinearCustomViewModel,
  limit?: number,
  workspaceId?: LinearWorkspaceSelection | null,
  options?: LinearReadOptions
): Promise<LinearCollectionResult<LinearCustomViewSummary>> {
  const params = {
    model,
    limit,
    workspaceId: workspaceId ?? undefined,
    ...linearReadForce(options)
  }
  return runLinearRequest(settings, 'listCustomViews', params)
}

export async function linearGetCustomView(
  settings: RuntimeLinearSettings,
  viewId: string,
  model: LinearCustomViewModel,
  workspaceId: string,
  options?: LinearReadOptions
): Promise<LinearCustomViewSummary | null> {
  const params = { viewId, model, workspaceId, ...linearReadForce(options) }
  return runLinearRequest(settings, 'getCustomView', params)
}

export async function linearListCustomViewIssues(
  settings: RuntimeLinearSettings,
  viewId: string,
  limit: number | undefined,
  workspaceId: string,
  options?: LinearReadOptions
): Promise<LinearCollectionResult<LinearIssue>> {
  const params = { viewId, limit, workspaceId, ...linearReadForce(options) }
  return runLinearRequest(settings, 'listCustomViewIssues', params)
}

export async function linearListCustomViewProjects(
  settings: RuntimeLinearSettings,
  viewId: string,
  limit: number | undefined,
  workspaceId: string,
  options?: LinearReadOptions
): Promise<LinearCollectionResult<LinearProjectSummary>> {
  const params = { viewId, limit, workspaceId, ...linearReadForce(options) }
  return runLinearRequest(settings, 'listCustomViewProjects', params)
}

export async function linearTeamStates(
  settings: RuntimeLinearSettings,
  teamId: string,
  workspaceId?: string | null
): Promise<LinearWorkflowState[]> {
  const params = { teamId, workspaceId: workspaceId ?? undefined }
  return runLinearRequest(settings, 'teamStates', params)
}

export async function linearTeamLabels(
  settings: RuntimeLinearSettings,
  teamId: string,
  workspaceId?: string | null
): Promise<LinearLabel[]> {
  const params = { teamId, workspaceId: workspaceId ?? undefined }
  return runLinearRequest(settings, 'teamLabels', params)
}

export async function linearTeamMembers(
  settings: RuntimeLinearSettings,
  teamId: string,
  workspaceId?: string | null
): Promise<LinearMember[]> {
  const params = { teamId, workspaceId: workspaceId ?? undefined }
  return runLinearRequest(settings, 'teamMembers', params)
}

import type { RuntimeClientEvent } from '../../../../shared/remote-runtime/session-graph/runtime-client-events'
import type { RuntimeTerminalShow } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { LinearCustomViewModel } from '../../../../shared/linear/project-types'
import type { LinearWorkspaceSelection } from '../../../../shared/linear/workspace-types'
import { clampLinearIssueListLimit } from '../../../../shared/linear/issue-read-limits'
import type { ResolvedWorktree } from '../../workspaces/catalog/runtime-worktree-path-identity'
import { getIssueComments } from '../../../linear/issues/linear-issue-comments'
import {
  createProject,
  getProject,
  listProjects
} from '../../../linear/projects/linear-project-queries'
import {
  getCustomView,
  listCustomViewIssues,
  listCustomViewProjects,
  listCustomViews
} from '../../../linear/custom-views/linear-custom-view-queries'
import { listProjectIssues } from '../../../linear/projects/linear-project-issue-queries'
import {
  getTeamLabels,
  getTeamMembers,
  getTeamStates,
  listTeams
} from '../../../linear/teams/linear-team-queries'

const clampLinearCollectionLimit = (limit: number) => Math.min(Math.max(1, limit), 50)

export type LinearLinkedIssueUpdatedEvent = Extract<
  RuntimeClientEvent,
  { type: 'linearLinkedIssueUpdated' }
>

export type RuntimeLinearCommandPorts = {
  runtimeAvailable: () => boolean
  showTerminal: (handle: string) => Promise<RuntimeTerminalShow>
  resolveWorkspaceSelector: (selector: string) => Promise<ResolvedWorktree>
  listResolvedWorktrees: () => Promise<ResolvedWorktree[]>
  setWorktreeMeta: (
    worktree: Pick<
      ResolvedWorktree,
      | 'id'
      | 'hostId'
      | 'linkedLinearIssue'
      | 'linkedLinearIssueWorkspaceId'
      | 'linkedLinearIssueOrganizationUrlKey'
    >,
    meta: {
      linkedLinearIssueWorkspaceId: string
      linkedLinearIssueOrganizationUrlKey: string | null
    }
  ) => void
  emitClientEvent: (event: LinearLinkedIssueUpdatedEvent) => void
}

// Root browse reads so write commands can reenter through this, preserving facade dispatch.
export class RuntimeLinearCommandBase {
  constructor(protected readonly ports: RuntimeLinearCommandPorts) {}

  linearIssueComments = getIssueComments
  linearListTeams = listTeams

  linearListProjects(
    query?: string,
    limit = 20,
    workspaceId?: LinearWorkspaceSelection,
    force?: boolean
  ): ReturnType<typeof listProjects> {
    return listProjects(query, clampLinearCollectionLimit(limit), workspaceId, force)
  }

  linearCreateProject = createProject
  linearGetProject = getProject

  linearListProjectIssues(
    projectId: string,
    limit = 20,
    workspaceId: string,
    force?: boolean
  ): ReturnType<typeof listProjectIssues> {
    return listProjectIssues(projectId, clampLinearIssueListLimit(limit), workspaceId, force)
  }

  linearListCustomViews(
    model: LinearCustomViewModel,
    limit = 20,
    workspaceId?: LinearWorkspaceSelection,
    force?: boolean
  ): ReturnType<typeof listCustomViews> {
    return listCustomViews(model, clampLinearCollectionLimit(limit), workspaceId, force)
  }

  linearGetCustomView = getCustomView

  linearListCustomViewIssues(
    viewId: string,
    limit = 20,
    workspaceId: string,
    force?: boolean
  ): ReturnType<typeof listCustomViewIssues> {
    return listCustomViewIssues(viewId, clampLinearIssueListLimit(limit), workspaceId, force)
  }

  linearListCustomViewProjects(
    viewId: string,
    limit = 20,
    workspaceId: string,
    force?: boolean
  ): ReturnType<typeof listCustomViewProjects> {
    return listCustomViewProjects(viewId, clampLinearCollectionLimit(limit), workspaceId, force)
  }

  linearTeamStates = getTeamStates
  linearTeamLabels = getTeamLabels
  linearTeamMembers = getTeamMembers
}

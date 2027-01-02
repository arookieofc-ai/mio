import {
  connect as connectLinear,
  disconnect as disconnectLinear,
  getStatus as getLinearStatus,
  selectWorkspace as selectLinearWorkspace,
  testConnection as testLinearConnection
} from '../../../linear/accounts/linear-account-client'
import { addIssueComment as addLinearIssueComment } from '../../../linear/issues/linear-issue-comments'
import {
  createIssue as createLinearIssue,
  updateIssue as updateLinearIssue
} from '../../../linear/issues/linear-issue-mutations'
import {
  getIssue as getLinearIssue,
  searchIssues as searchLinearIssues
} from '../../../linear/issues/linear-issue-lookups'
import {
  listIssues as listLinearIssues,
  type LinearListFilter
} from '../../../linear/issues/linear-issue-listing'
import type { LinearIssueListOptions } from '../../../linear/issues/linear-issue-query-documents'
import { readLinearIssueContext } from '../../../linear/issues/context/read-issue-context'
import { searchLinearIssuesForAgents } from '../../../linear/issues/context/issue-context-resolution'
import type { LinearIssueRequest } from '../../../../shared/linear/agent-access'
import { clampLinearIssueListLimit } from '../../../../shared/linear/issue-read-limits'
import type { LinearWorkspaceSelection } from '../../../../shared/linear/workspace-types'
import { RuntimeLinearReadCommands } from './runtime-linear-read-commands'

export class RuntimeLinearCommands extends RuntimeLinearReadCommands {
  linearConnect = connectLinear

  async linearDisconnect(workspaceId?: string): Promise<{ ok: true }> {
    await disconnectLinear(workspaceId)
    return { ok: true }
  }

  linearSelectWorkspace = selectLinearWorkspace
  linearStatus = getLinearStatus
  linearTestConnection = testLinearConnection

  async linearSearchIssues(
    query: string,
    limit = 20,
    workspaceId?: LinearWorkspaceSelection
  ): ReturnType<typeof searchLinearIssues> {
    return searchLinearIssues(query, Math.min(Math.max(1, limit), 50), workspaceId)
  }

  linearSearchForAgents = searchLinearIssuesForAgents

  linearIssueContext(request: LinearIssueRequest): ReturnType<typeof readLinearIssueContext> {
    return readLinearIssueContext(request, (context) => this.linearResolveCurrentIssue(context))
  }

  async linearListIssues(
    filter?: LinearListFilter,
    limit = 20,
    workspaceId?: LinearWorkspaceSelection,
    options?: LinearIssueListOptions
  ): ReturnType<typeof listLinearIssues> {
    return listLinearIssues(filter, clampLinearIssueListLimit(limit), workspaceId, options)
  }

  async linearCreateIssue(
    teamId: string,
    title: string,
    description?: string,
    workspaceId?: string,
    parentIssueId?: string,
    projectId?: string | null,
    options?: {
      stateId?: string
      priority?: number
      estimate?: number | null
      dueDate?: string | null
      assigneeId?: string | null
      labelIds?: string[]
    }
  ): ReturnType<typeof createLinearIssue> {
    return createLinearIssue(teamId, title, description, workspaceId, {
      parentId: parentIssueId,
      projectId,
      ...options
    })
  }

  linearGetIssue = getLinearIssue
  linearUpdateIssue = updateLinearIssue
  linearAddIssueComment = addLinearIssueComment
}

import type { LinearProjectSummary } from './project-types'

export type LinearIssueIdentity = {
  id: string
  identifier: string
  title: string
  url: string
}

export type LinearIssue = LinearIssueIdentity & {
  workspaceId?: string
  workspaceName?: string
  branchName?: string
  description?: string
  descriptionImageUrls?: Record<string, string>
  state: {
    name: string
    type: string
    color: string
  }
  team: {
    id: string
    name: string
    key: string
  }
  project?: LinearProjectSummary
  subIssues?: LinearIssueChildSummary[]
  labels: string[]
  labelIds: string[]
  assignee?: {
    id: string
    displayName: string
    avatarUrl?: string
  }
  estimate?: number | null
  priority: number
  dueDate?: string | null
  updatedAt: string
}

export const LINEAR_CLOSED_STATE_TYPES: readonly string[] = ['completed', 'canceled', 'duplicate']

export type LinearIssueChildSummary = LinearIssueIdentity & {
  state?: LinearIssue['state']
}

export type LinearComment = {
  id: string
  body: string
  createdAt: string
  user?: {
    displayName: string
    avatarUrl?: string
  }
}

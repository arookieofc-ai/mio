import type { DetailComment } from './mobile-tasks-provider-detail-types'
import type { TuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent'
import type { TaskProvider } from '../../../src/shared/work-items/task-providers'
import type { GitHubProjectSettings } from './project-board/github-project-reference'
import type { GitHubProjectIdentity as GitHubProjectRef } from '../../../src/shared/github/projects/project-identity'
import type {
  GitHubProjectField as SharedProjectField,
  GitHubProjectFieldValue as SharedProjectFieldValue,
  GitHubProjectIteration,
  GitHubProjectRow as SharedProjectRow,
  GitHubProjectSortDirection,
  GitHubProjectUser,
  GitHubProjectView
} from '../../../src/shared/github/projects/project-types'
import type { GitHubTaskKind } from '../../../src/shared/work-items/task-github-search'
import type {
  TaskResumeState as SharedTaskResumeState,
  TaskViewPresetId
} from '../../../src/shared/ui-chrome/ui-chrome-types'

export type { GitHubTaskKind } from '../../../src/shared/work-items/task-github-search'
export type {
  LinearDisplayProperty,
  LinearGroupBy,
  LinearOrderBy,
  LinearViewMode
} from '../../../src/shared/linear/issue-view-resume-state'
export type {
  GitHubIssueType,
  GitHubProjectFieldMutationValue
} from '../../../src/shared/github/projects/project-types'

export type GitHubMode = GitHubTaskKind | 'project'

export type GitHubPreset = Exclude<TaskViewPresetId, 'all'>

export type GitLabView = 'project' | 'todos'

export type GitLabFilter = 'opened' | 'merged' | 'closed' | 'all'

export type LinearFilter = 'assigned' | 'created' | 'all' | 'completed'

export type TaskSort = 'updated' | 'repository'

export type DetailCommentGroup =
  | { kind: 'standalone'; comment: DetailComment }
  | { kind: 'thread'; threadId: string; root: DetailComment; replies: DetailComment[] }

export type TaskResumeState = Pick<
  SharedTaskResumeState,
  | 'githubMode'
  | 'githubItemsPreset'
  | 'githubItemsQuery'
  | 'githubProjectHiddenFieldIdsByView'
  | 'linearPreset'
  | 'linearQuery'
  | 'jiraPreset'
  | 'jiraQuery'
>

export type RuntimeTaskSettings = {
  defaultTuiAgent?: TuiAgent | 'blank' | null
  disabledTuiAgents?: TuiAgent[]
  agentCmdOverrides?: Record<string, string>
  defaultTaskSource?: TaskProvider
  defaultTaskViewPreset?: GitHubPreset | 'all'
  visibleTaskProviders?: TaskProvider[]
  defaultRepoSelection?: string[] | null
  defaultLinearTeamSelection?: string[] | null
  githubProjects?: GitHubProjectSettings
}

export type LinearWorkspace = {
  id: string
  organizationName?: string
  displayName?: string
}

type ProjectField<Kind extends SharedProjectField['kind']> = Extract<
  SharedProjectField,
  { kind: Kind }
>

// Older hosts can omit iteration completion metadata.
export type GitHubProjectField =
  | (Omit<ProjectField<'field'>, 'dataType'> & { dataType: string })
  | ProjectField<'single-select'>
  | (Omit<ProjectField<'iteration'>, 'iterations'> & {
      iterations: (Omit<GitHubProjectIteration, 'completed'> &
        Partial<Pick<GitHubProjectIteration, 'completed'>>)[]
    })

export type GitHubProjectSort = {
  direction: GitHubProjectSortDirection
  field: GitHubProjectField
}

type ProjectFieldValue<Kind extends SharedProjectFieldValue['kind']> = Extract<
  SharedProjectFieldValue,
  { kind: Kind }
>

export type GitHubProjectFieldValue =
  | ProjectFieldValue<'single-select' | 'text' | 'number' | 'labels'>
  | Omit<ProjectFieldValue<'iteration'>, 'fieldName'>
  | Omit<ProjectFieldValue<'date'>, 'fieldName'>
  | (Omit<ProjectFieldValue<'users'>, 'users'> & {
      users: Pick<GitHubProjectUser, 'login' | 'name'>[]
    })

type ProjectRowContent = SharedProjectRow['content']
type OptionalProjectRowContent = 'stateReason' | 'issueType' | 'parentIssue'

export type GitHubProjectRow = Pick<SharedProjectRow, 'id' | 'itemType' | 'updatedAt'> & {
  // Keep the mobile shape explicit so a new host field does not become required here.
  content: Pick<
    ProjectRowContent,
    | 'number'
    | 'title'
    | 'body'
    | 'url'
    | 'state'
    | 'isDraft'
    | 'repository'
    | 'labels'
    | 'subIssuesProgress'
    | 'linkedPullRequests'
  > &
    Partial<Pick<ProjectRowContent, OptionalProjectRowContent>> & {
      assignees: Pick<GitHubProjectUser, 'login' | 'name'>[]
    }
  fieldValuesByFieldId?: Record<string, GitHubProjectFieldValue>
  position?: number
}

export type GitHubProjectTable = {
  project: GitHubProjectRef & {
    id: string
    title: string
    url: string
  }
  selectedView: Pick<GitHubProjectView, 'id' | 'number' | 'name' | 'filter' | 'layout'> & {
    fields?: GitHubProjectField[]
    groupByFields?: GitHubProjectField[]
    sortByFields?: GitHubProjectSort[]
  }
  rows: GitHubProjectRow[]
  totalCount: number
  parentFieldDropped?: boolean
}

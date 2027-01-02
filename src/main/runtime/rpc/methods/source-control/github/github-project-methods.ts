import { workspaceCall } from '../../method-by-permission'
import { SlugRepo } from '../../../../../../shared/rpc-contract/github/github-repo-target-params'
import {
  ClearProjectItemField,
  GithubProjectListAccessibleParams,
  ProjectItemField,
  ProjectRef,
  ProjectViewTable,
  ProjectViews,
  ProjectWorkItemDetailsBySlug,
  SlugAssignableUsers,
  SlugIssueComment,
  SlugIssueCommentDelete,
  SlugIssueCommentEdit,
  SlugIssueTypeUpdate,
  SlugIssueUpdate,
  SlugPullRequestUpdate
} from '../../../../../../shared/rpc-contract/github/github-project-params'

export const GITHUB_PROJECT_METHODS = [
  workspaceCall(
    'github.project.listAccessible',
    GithubProjectListAccessibleParams,
    'listGitHubProjects'
  ),
  workspaceCall('github.project.listLabelsBySlug', SlugRepo, 'listGitHubLabelsBySlug'),
  workspaceCall(
    'github.project.listAssignableUsersBySlug',
    SlugAssignableUsers,
    'listGitHubAssignableUsersBySlug'
  ),
  workspaceCall('github.project.listIssueTypesBySlug', SlugRepo, 'listGitHubIssueTypesBySlug'),
  workspaceCall('github.project.resolveRef', ProjectRef, 'resolveGitHubProjectRef'),
  workspaceCall('github.project.listViews', ProjectViews, 'listGitHubProjectViews'),
  workspaceCall('github.project.viewTable', ProjectViewTable, 'getGitHubProjectViewTable'),
  workspaceCall(
    'github.project.workItemDetailsBySlug',
    ProjectWorkItemDetailsBySlug,
    'getGitHubProjectWorkItemDetailsBySlug'
  ),
  workspaceCall('github.project.updateItemField', ProjectItemField, 'updateGitHubProjectItemField'),
  workspaceCall(
    'github.project.clearItemField',
    ClearProjectItemField,
    'clearGitHubProjectItemField'
  ),
  workspaceCall('github.project.updateIssueBySlug', SlugIssueUpdate, 'updateGitHubIssueBySlug'),
  workspaceCall(
    'github.project.updatePullRequestBySlug',
    SlugPullRequestUpdate,
    'updateGitHubPullRequestBySlug'
  ),
  workspaceCall(
    'github.project.updateIssueTypeBySlug',
    SlugIssueTypeUpdate,
    'updateGitHubIssueTypeBySlug'
  ),
  workspaceCall(
    'github.project.addIssueCommentBySlug',
    SlugIssueComment,
    'addGitHubIssueCommentBySlug'
  ),
  workspaceCall(
    'github.project.updateIssueCommentBySlug',
    SlugIssueCommentEdit,
    'updateGitHubIssueCommentBySlug'
  ),
  workspaceCall(
    'github.project.deleteIssueCommentBySlug',
    SlugIssueCommentDelete,
    'deleteGitHubIssueCommentBySlug'
  )
]

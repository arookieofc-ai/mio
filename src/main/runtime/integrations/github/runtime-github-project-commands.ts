import {
  addIssueCommentBySlug,
  deleteIssueCommentBySlug,
  updateIssueCommentBySlug
} from '../../../github/project-view/issue-comment-mutations'
import {
  clearProjectItemFieldValue,
  updateProjectItemFieldValue
} from '../../../github/project-view/project-field-mutations'
import { getProjectViewTable } from '../../../github/project-view/project-view-table'
import { getWorkItemDetailsBySlug } from '../../../github/project-view/work-item-details'
import { listAccessibleProjects } from '../../../github/project-view/project-view-discovery'
import {
  listAssignableUsersBySlug,
  listIssueTypesBySlug,
  listLabelsBySlug
} from '../../../github/project-view/repository-field-options'
import { listProjectViews } from '../../../github/project-view/project-view-listing'
import { resolveProjectRef } from '../../../github/project-view/project-view-reference'
import { updateIssueBySlug } from '../../../github/project-view/mutations'
import { updateIssueTypeBySlug } from '../../../github/project-view/issue-type-mutation'
import { updatePullRequestBySlug } from '../../../github/project-view/pull-request-mutation'
import { listGitHubNotifications } from '../../../github/client/fetch/get-notifications'
import {
  markAllGitHubNotificationsRead,
  markGitHubNotificationDone,
  markGitHubNotificationRead
} from '../../../github/client/update/notification-thread'

export class RuntimeGitHubProjectCommands {
  readonly listGitHubProjects = listAccessibleProjects
  readonly listGitHubLabelsBySlug = listLabelsBySlug
  readonly listGitHubAssignableUsersBySlug = listAssignableUsersBySlug
  readonly listGitHubIssueTypesBySlug = listIssueTypesBySlug
  readonly resolveGitHubProjectRef = resolveProjectRef
  readonly listGitHubProjectViews = listProjectViews
  readonly getGitHubProjectViewTable = getProjectViewTable
  readonly getGitHubProjectWorkItemDetailsBySlug = getWorkItemDetailsBySlug
  readonly updateGitHubProjectItemField = updateProjectItemFieldValue
  readonly clearGitHubProjectItemField = clearProjectItemFieldValue
  readonly updateGitHubIssueBySlug = updateIssueBySlug
  readonly updateGitHubPullRequestBySlug = updatePullRequestBySlug
  readonly updateGitHubIssueTypeBySlug = updateIssueTypeBySlug
  readonly addGitHubIssueCommentBySlug = addIssueCommentBySlug
  readonly updateGitHubIssueCommentBySlug = updateIssueCommentBySlug
  readonly deleteGitHubIssueCommentBySlug = deleteIssueCommentBySlug
  readonly listGitHubNotifications = listGitHubNotifications
  readonly markGitHubNotificationRead = markGitHubNotificationRead
  readonly markGitHubNotificationDone = markGitHubNotificationDone
  readonly markAllGitHubNotificationsRead = markAllGitHubNotificationsRead
}

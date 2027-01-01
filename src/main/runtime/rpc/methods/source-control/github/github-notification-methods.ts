import { workspaceCall } from '../../method-by-permission'
import {
  ListNotifications,
  MarkAllNotificationsRead,
  NotificationThread
} from '../../../../../../shared/rpc-contract/github/github-notification-params'

export const GITHUB_NOTIFICATION_METHODS = [
  workspaceCall('github.getNotifications', ListNotifications, 'listGitHubNotifications'),
  workspaceCall('github.markNotificationRead', NotificationThread, 'markGitHubNotificationRead'),
  workspaceCall('github.markNotificationDone', NotificationThread, 'markGitHubNotificationDone'),
  workspaceCall(
    'github.markAllNotificationsRead',
    MarkAllNotificationsRead,
    'markAllGitHubNotificationsRead'
  )
]

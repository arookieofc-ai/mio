import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'

export type GitHubWorkItemStatusItem = Pick<GitHubWorkItem, 'type' | 'state'>

export function getTaskPageGitHubWorkItemStateLabel(
  item: GitHubWorkItemStatusItem,
  t: Translate = translate
): string {
  if (item.type === 'pr') {
    if (item.state === 'merged') {
      return t('auto.components.github.pr.merge.state.83ecdbb4a6', 'Merged')
    }
    if (item.state === 'draft') {
      return t('auto.components.TaskPage.054bf695cc', 'Draft')
    }
  }

  return item.state === 'closed'
    ? t('auto.components.TaskPage.d09bf34db7', 'Closed')
    : t('auto.components.TaskPage.606a85c774', 'Open')
}

export function getTaskPageGitHubPRIconTone(item: GitHubWorkItemStatusItem): string {
  if (item.type !== 'pr') {
    return 'text-muted-foreground'
  }

  switch (item.state) {
    case 'draft':
      return 'text-muted-foreground'
    case 'open':
      return 'text-emerald-600 dark:text-emerald-400'
    case 'merged':
      return 'text-purple-600 dark:text-purple-300'
    case 'closed':
      return 'text-rose-600 dark:text-rose-300'
  }
}

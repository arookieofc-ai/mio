import type { Translate } from '../../i18n/mobile-i18n'

const PAGE_LABELS = {
  repos: (t) => t('tasks.filterSheet.repositories', 'Repositories'),
  sort: (t) => t('tasks.filterSheet.sort', 'Sort'),
  issueSource: (t) => t('tasks.filterSheet.issueSource', 'Issue source'),
  project: (t) => t('tasks.filterSheet.project', 'Project'),
  projectView: (t) => t('tasks.filterSheet.view', 'View'),
  projectFields: (t) => t('tasks.filterSheet.fields', 'Fields'),
  linearTeams: (t) => t('tasks.filterSheet.teams', 'Teams'),
  linearWorkspace: (t) => t('tasks.filterSheet.workspace', 'Workspace'),
  linearLayout: (t) => t('tasks.filterSheet.layout', 'Layout'),
  linearGroup: (t) => t('tasks.filterSheet.groupBy', 'Group by'),
  linearOrder: (t) => t('tasks.filterSheet.orderBy', 'Order by'),
  linearDisplay: (t) => t('tasks.filterSheet.showOnRows', 'Show on rows'),
  jiraSite: (t) => t('tasks.filterSheet.site', 'Site')
} satisfies Record<string, (t: Translate) => string>

export type MobileTasksFilterPageKey = keyof typeof PAGE_LABELS

export function mobileTasksFilterPageTitle(page: MobileTasksFilterPageKey, t: Translate): string
export function mobileTasksFilterPageTitle(
  page: MobileTasksFilterPageKey,
  t: Translate
): string | undefined {
  return typeof page === 'string' && Object.hasOwn(PAGE_LABELS, page)
    ? PAGE_LABELS[page](t)
    : undefined
}

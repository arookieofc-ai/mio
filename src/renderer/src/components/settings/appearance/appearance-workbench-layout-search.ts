import type { SettingsSearchEntry } from '../search/settings-search'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getWorkbenchLayoutEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    title: translate('workbenchLayout.title', 'Workbench layout'),
    description: translate(
      'workbenchLayout.description',
      'Choose the panel layout and toolbar density.'
    ),
    keywords: [
      ...translateSearchKeyword('workbenchLayout.islands', 'Islands'),
      ...translateSearchKeyword('workbenchLayout.compact', 'Islands compact'),
      ...translateSearchKeyword('workbenchLayout.classic', 'Classic')
    ]
  }
])

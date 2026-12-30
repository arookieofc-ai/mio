import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { accountServiceKeywords } from './account-services'

export const getMagpieSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('accounts.magpieAccounts.title', 'Import from Magpie'),
    description: translate('accounts.directory.find', 'Search services or accounts'),
    keywords: translateSearchKeyword('accounts.magpieAccounts.title', 'Import from Magpie', {
      aliases: ['Magpie', 'API', ...accountServiceKeywords]
    })
  }
])

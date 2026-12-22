import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getMagpieSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('accounts.magpieAccounts.title', 'Import from Magpie'),
    description: translate('accounts.magpieAccounts.action', 'Import all'),
    keywords: translateSearchKeyword('accounts.magpieAccounts.title', 'Import from Magpie', {
      aliases: ['Magpie', 'API', 'Copilot', 'Gemini', 'OpenCode', 'Devin', 'Codex', 'Claude']
    })
  }
])

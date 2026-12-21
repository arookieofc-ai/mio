import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getMagpieSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('accounts.magpieAccounts.title', 'Magpie accounts'),
    description: translate('accounts.magpieAccounts.action', 'Import all accounts'),
    keywords: translateSearchKeyword('accounts.magpieAccounts.title', 'Magpie accounts', {
      aliases: ['Copilot', 'Gemini', 'OpenCode', 'Devin', 'Codex', 'Claude']
    })
  }
])

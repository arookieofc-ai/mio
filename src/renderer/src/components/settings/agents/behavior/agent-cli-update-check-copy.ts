import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywords } from '../../search/settings-search-keywords'

export function getAgentCliUpdateCheckTitle(t: Translate = translate): string {
  return t('settings.agents.cliUpdateCheck.title', 'Agent CLI updates')
}

export function getAgentCliUpdateCheckDescription(t: Translate = translate): string {
  return t(
    'settings.agents.cliUpdateCheck.description',
    'Update supported local CLIs between sessions'
  )
}

export function getAgentCliUpdateCheckSearchKeywords(t?: Translate): string[] {
  return searchKeywords(
    [
      { key: 'agentCliUpdate.auto', fallback: 'Auto-update' },
      { key: 'agentCliUpdate.remind', fallback: 'Update reminder' },
      {
        key: 'settings.agents.cliUpdateCheck.keywordCheckForUpdates',
        fallback: 'Check for agent CLI updates'
      },
      { key: 'settings.agents.cliUpdateCheck.keywordCli', fallback: 'cli' },
      { key: 'settings.agents.cliUpdateCheck.keywordUpdate', fallback: 'update' },
      { key: 'settings.agents.cliUpdateCheck.keywordUpdates', fallback: 'updates' },
      { key: 'settings.agents.cliUpdateCheck.keywordCheck', fallback: 'check' },
      { key: 'settings.agents.cliUpdateCheck.keywordVersion', fallback: 'version' }
    ],
    t
  )
}

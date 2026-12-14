import { translate } from '@/i18n/i18n'
import { CODEX_SLASH_COMMAND_DESCRIPTIONS } from './native-chat-codex-slash-command-descriptions'
import { OMP_SLASH_COMMAND_DESCRIPTIONS } from './native-chat-omp-slash-command-descriptions'
import { OPENCODE_SLASH_COMMAND_DESCRIPTIONS } from './native-chat-opencode-slash-command-descriptions'
import { slashCommandDescriptionTable } from './native-chat-slash-command-description-table'

/** Command name -> curated English description -> localized copy. */
export type SlashCommandDescriptionCopy = Record<string, Record<string, () => string>>

const SHARED_SLASH_COMMAND_DESCRIPTIONS: SlashCommandDescriptionCopy = slashCommandDescriptionTable(
  [
    ['clear', 'Clear the conversation', 'clearConversation'],
    ['clear', 'Clear conversation history', 'clearHistory'],
    ['help', 'Show available commands', 'help'],
    ['compact', 'Summarize and compact the conversation', 'compactSummarize'],
    ['compact', 'Compact conversation context', 'compactContext'],
    ['init', 'Initialize a CLAUDE.md', 'initClaude'],
    ['review', 'Review the current changes', 'review'],
    ['context', 'Show context usage', 'contextUsage'],
    ['model', 'Choose the model', 'model'],
    ['effort', 'Choose reasoning effort', 'effort'],
    ['mcp', 'Manage MCP servers', 'mcpManage'],
    ['usage', 'View account usage', 'usageAccount'],
    ['status', 'View status in Terminal', 'statusTerminal'],
    ['config', 'Open settings in Terminal', 'settings'],
    ['help', 'Show help in Terminal', 'helpTerminal']
  ]
)
SHARED_SLASH_COMMAND_DESCRIPTIONS.clear['Clear conversation context'] = () =>
  translate('components.native-chat.composer.clearDescription', 'Clear conversation context')

const SLASH_COMMAND_DESCRIPTION_TABLES = [
  SHARED_SLASH_COMMAND_DESCRIPTIONS,
  CODEX_SLASH_COMMAND_DESCRIPTIONS,
  OMP_SLASH_COMMAND_DESCRIPTIONS,
  OPENCODE_SLASH_COMMAND_DESCRIPTIONS
]

/** Localize curated descriptions by command name; agent-reported or older-host text passes through. */
export function localizeSlashCommandDescription(
  name: string,
  description: string | undefined
): string | undefined {
  if (!description) {
    return description
  }
  for (const table of SLASH_COMMAND_DESCRIPTION_TABLES) {
    const byDescription = Object.hasOwn(table, name) ? table[name] : undefined
    if (byDescription && Object.hasOwn(byDescription, description)) {
      return byDescription[description]()
    }
  }
  return description
}

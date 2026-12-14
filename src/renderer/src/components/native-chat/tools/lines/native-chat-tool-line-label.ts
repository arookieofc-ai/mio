import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatToolRowVerb } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-label'

/** Keep literal translation call sites for extraction; parity tests match the shared mobile record. */
const TOOL_ROW_WORDS = new Map([
  ['running', (t) => t('components.native-chat.tool.row.running', 'Running')],
  ['ran', (t) => t('components.native-chat.tool.row.ran', 'Ran')],
  ['reading', (t) => t('components.native-chat.tool.row.reading', 'Reading')],
  ['read', (t) => t('components.native-chat.tool.row.read', 'Read')],
  ['triedRead', (t) => t('components.native-chat.tool.row.triedRead', 'Tried to read')],
  ['editing', (t) => t('components.native-chat.tool.row.editing', 'Editing')],
  ['edited', (t) => t('components.native-chat.tool.row.edited', 'Edited')],
  ['triedEdit', (t) => t('components.native-chat.tool.row.triedEdit', 'Tried to edit')],
  ['added', (t) => t('components.native-chat.tool.row.added', 'Added')],
  ['deleted', (t) => t('components.native-chat.tool.row.deleted', 'Deleted')],
  ['renamed', (t) => t('components.native-chat.tool.row.renamed', 'Renamed')],
  ['subagent', (t) => t('components.native-chat.tool.row.subagent', 'Subagent')],
  ['searching', (t) => t('components.native-chat.tool.row.searching', 'Searching')],
  ['searched', (t) => t('components.native-chat.tool.row.searched', 'Searched')],
  ['triedSearch', (t) => t('components.native-chat.tool.row.triedSearch', 'Tried to search')],
  ['listing', (t) => t('components.native-chat.tool.row.listing', 'Listing')],
  ['listed', (t) => t('components.native-chat.tool.row.listed', 'Listed')],
  ['triedList', (t) => t('components.native-chat.tool.row.triedList', 'Tried to list')],
  ['fetching', (t) => t('components.native-chat.tool.row.fetching', 'Fetching')],
  ['fetched', (t) => t('components.native-chat.tool.row.fetched', 'Fetched')],
  ['triedFetch', (t) => t('components.native-chat.tool.row.triedFetch', 'Tried to fetch')],
  ['searchingWeb', (t) => t('components.native-chat.tool.row.searchingWeb', 'Searching the web')],
  ['searchedWeb', (t) => t('components.native-chat.tool.row.searchedWeb', 'Searched the web')],
  [
    'triedSearchWeb',
    (t) => t('components.native-chat.tool.row.triedSearchWeb', 'Tried to search the web')
  ]
] as const satisfies readonly (readonly [NativeChatToolRowVerb, (t: Translate) => string])[])

export function nativeChatToolRowVerb(verb: NativeChatToolRowVerb, t?: Translate): string
export function nativeChatToolRowVerb(
  verb: NativeChatToolRowVerb,
  t: Translate = translate
): string | undefined {
  return TOOL_ROW_WORDS.get(verb)?.(t)
}

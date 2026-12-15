// Summarize categories in first-use order using the same vocabulary as glyphs so headers and icons agree.

import {
  nativeChatToolCategory,
  type NativeChatToolCategory,
  type NativeChatToolCategoryCall
} from './native-chat-tool-icon'
import { toolInputCommand } from './native-chat-tool-summary'
import { withoutCompanionDiffs } from './native-chat-companion-diff'
import { isToolCallBlock, type NativeChatBlock } from '../native-chat-types'

export type NativeChatToolRunClause = {
  category: NativeChatToolCategory
  count: number
}

/** Count categories in first-use order so the sentence follows the work, not count ranking. */
export function nativeChatToolRunClauses(
  calls: readonly NativeChatToolCategoryCall[]
): NativeChatToolRunClause[] {
  const counts = new Map<NativeChatToolCategory, number>()
  for (const call of calls) {
    const category = nativeChatToolCategory(call.name, call.mcpIdentity, call.input) ?? 'other'
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  return [...counts].map(([category, count]) => ({ category, count }))
}

// Only these languages start a mid-sentence clause lowercase; German nouns and others keep their casing.
const LOWERCASE_CONTINUATION_LANGUAGES = new Set(['en', 'es', 'fr', 'pt', 'ru', 'tr'])

export function continueNativeChatToolRunClause(clause: string, locale: string): string {
  return LOWERCASE_CONTINUATION_LANGUAGES.has(locale.split('-')[0].toLowerCase())
    ? `${clause.charAt(0).toLocaleLowerCase(locale)}${clause.slice(1)}`
    : clause
}

/** Capitalize only the first clause; locale-lowercase later first characters while preserving internal acronyms. */
export function joinNativeChatToolRunClauses(
  clauses: readonly string[],
  format: {
    continuation?: (clause: string) => string
    pair: (first: string, second: string) => string
    list: (leading: readonly string[], last: string) => string
  }
): string {
  const continued = clauses.map((clause, index) =>
    index === 0 || clause.length === 0
      ? clause
      : format.continuation
        ? format.continuation(clause)
        : `${clause[0].toLocaleLowerCase()}${clause.slice(1)}`
  )
  if (continued.length === 0) {
    return ''
  }
  if (continued.length === 1) {
    return continued[0]
  }
  if (continued.length === 2) {
    return format.pair(continued[0], continued[1])
  }
  return format.list(continued.slice(0, -1), continued.at(-1) ?? '')
}

export type NativeChatToolRunSentenceWords = {
  continuation?: (clause: string) => string
  clause: (category: NativeChatToolCategory, count: number, live: boolean) => string
  pair: (first: string, second: string) => string
  list: (leading: readonly string[], last: string) => string
}

/** The one line a run reads as: past tense once settled, present while live. */
export function nativeChatToolRunSentence(
  blocks: readonly NativeChatBlock[],
  { live = false }: { live?: boolean },
  words: NativeChatToolRunSentenceWords
): string | null {
  const calls = withoutCompanionDiffs(blocks.filter(isToolCallBlock))
  if (calls.length === 0) {
    return null
  }
  // Settled lone shell calls show their command instead of Ran 1 command. While live, commands stay in the adjacent preview;
  // keep header shape stable when another call arrives.
  if (calls.length === 1 && !live) {
    const command = toolInputCommand(calls[0].input)
    if (command !== null && command.length > 0) {
      return command
    }
  }
  return joinNativeChatToolRunClauses(
    nativeChatToolRunClauses(calls).map(({ category, count }) =>
      words.clause(category, count, live)
    ),
    words
  )
}

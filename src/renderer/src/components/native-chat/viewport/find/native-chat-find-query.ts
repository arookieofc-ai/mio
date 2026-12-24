import { createContext, useContext } from 'react'
import { buildLocaleLowercaseIndex } from '../../../../../../shared/locale-lowercase-index'
import {
  ellipsizeCodeUnits,
  sliceFromCodeUnitStart
} from '../../../../../../shared/text/surrogate-safe-text-slice'

/** What the chat's Find bar searches for while it's open; '' when closed. Rows that keep text out of
 *  the DOM while folded read it to open on a match, so find can see and step to that text. */
export const NativeChatFindQueryContext = createContext('')

export function useNativeChatFindQuery(): string {
  return useContext(NativeChatFindQueryContext)
}

/** Case-insensitive, as the Find bar matches. */
export function nativeChatFindHits(text: string, query: string): boolean {
  return query.length > 0 && text.toLocaleLowerCase().includes(query.toLocaleLowerCase())
}

const EXCERPT_CONTEXT = 120

/** The first match with a little text on each side, so a long text takes a few lines; null without one. */
export function nativeChatFindExcerpt(text: string, query: string): string | null {
  if (!nativeChatFindHits(text, query)) {
    return null
  }
  const folded = buildLocaleLowercaseIndex(text)
  const match = folded.text.indexOf(query.toLocaleLowerCase())
  const at = folded.originalStartByNormalizedOffset?.[match] ?? match
  const start = Math.max(0, at - EXCERPT_CONTEXT)
  const excerpt = ellipsizeCodeUnits(
    sliceFromCodeUnitStart(text, start),
    2 * EXCERPT_CONTEXT + query.length
  )
  return start > 0 ? `…${excerpt}` : excerpt
}

import { useSyncExternalStore } from 'react'
import {
  readNativeChatQuotableSelection,
  selectedTextEdges
} from '../../../../../../src/shared/native-chat/input/quotes/native-chat-quote-selection'
import type { MobileNativeChatSelectionQuote } from './use-mobile-native-chat-selection-quote'

// Read only when the selection changes, not per render: the text depends on layout, and the tab's
// own mount can squeeze the transcript to zero height, which blanks it and unmounts the tab again.
let quote: MobileNativeChatSelectionQuote | null = null
let subscriberCount = 0

function subscribe(onChange: () => void): () => void {
  const update = () => {
    const next = readQuote()
    // The same passage keeps its snapshot, so a nudged handle redraws nothing.
    if (next?.text !== quote?.text || next?.replyId !== quote?.replyId) {
      quote = next
    }
    onChange()
  }
  subscriberCount += 1
  update()
  document.addEventListener('selectionchange', update)
  return () => {
    document.removeEventListener('selectionchange', update)
    subscriberCount -= 1
    // Unwatched selection changes never reach the cache, so a later mount must not render it.
    if (subscriberCount === 0) {
      quote = null
    }
  }
}

function readQuote(): MobileNativeChatSelectionQuote | null {
  const selected = readNativeChatQuotableSelection(document.body)
  if (!selected) {
    return null
  }
  const source =
    'source' in selected && selected.source instanceof Element
      ? selected.source
      : (selectedTextEdges(selected.range)?.first.parentElement?.closest(
          '[data-native-chat-quote-source]'
        ) ?? null)
  return {
    text: selected.text,
    replyId: source?.getAttribute('data-native-chat-reply-id') ?? null
  }
}

/** The agent-reply passage the page's selection holds, as desktop's Add to chat reads it; null otherwise. */
export function useMobileNativeChatSelectionQuote(): MobileNativeChatSelectionQuote | null {
  return useSyncExternalStore(subscribe, () => quote)
}

/** Once a passage is acted on, its handles and the selection bar go. */
export function clearMobileNativeChatSelection(): void {
  document.getSelection()?.removeAllRanges()
}

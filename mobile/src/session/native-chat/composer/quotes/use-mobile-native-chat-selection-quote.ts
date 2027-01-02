export type MobileNativeChatSelectionQuote = {
  text: string
  /** The reply it is from, whose actions sheet the selection bar opens. */
  replyId: string | null
}

// Native screens draw no DOM selection; only the page offers a quote.
export function useMobileNativeChatSelectionQuote(): MobileNativeChatSelectionQuote | null {
  return null
}

export function clearMobileNativeChatSelection(): void {}

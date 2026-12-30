import { useEffect } from 'react'
import { NATIVE_CHAT_FOCUS_CLAIMED_EVENT, TERMINAL_FOCUS_CLAIMED_EVENT } from '@/constants/terminal'

const FOCUS_CLAIM_EVENTS = [TERMINAL_FOCUS_CLAIMED_EVENT, NATIVE_CHAT_FOCUS_CLAIMED_EVENT]

export function useBrowserFocusClaimCancellation(
  isActive: boolean,
  cancelAddressBarFocusGrab: () => void
): void {
  useEffect(() => {
    if (!isActive) {
      return
    }
    FOCUS_CLAIM_EVENTS.forEach((event) => window.addEventListener(event, cancelAddressBarFocusGrab))
    return () =>
      FOCUS_CLAIM_EVENTS.forEach((event) =>
        window.removeEventListener(event, cancelAddressBarFocusGrab)
      )
  }, [cancelAddressBarFocusGrab, isActive])
}

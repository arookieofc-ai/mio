import { useEffect } from 'react'
import { AccessibilityInfo } from 'react-native'
import type { HostScreenController } from '../use-host-screen-controller'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'

const NOTICE_TOAST_MS = 3_000

export function useHostListNotice({
  state,
  noticeParam,
  routeNotice,
  setDismissedNotice
}: HostScreenController) {
  const t = useMobileTranslation()
  const {
    actionError,
    actionRetry,
    serverNotice,
    setActionError,
    setActionRetry,
    setServerNotice
  } = state
  const sheetOpen =
    state.showWorkspaceOptions || state.actionTarget !== null || state.showNewWorktree
  const notice = sheetOpen ? null : actionError || serverNotice || routeNotice || null
  // Keyed to the notice alone, so other updates to the page don't restart its three seconds.
  useEffect(() => {
    if (!notice) {
      return
    }
    AccessibilityInfo.announceForAccessibility(notice)
    const timer = setTimeout(
      () => {
        if (actionError) {
          setActionError('')
          setActionRetry(null)
        } else if (serverNotice) {
          setServerNotice(null)
        } else {
          setDismissedNotice(noticeParam ?? null)
        }
      },
      actionError && actionRetry ? 5_000 : NOTICE_TOAST_MS
    )
    return () => clearTimeout(timer)
  }, [
    notice,
    actionError,
    actionRetry,
    serverNotice,
    setActionError,
    setActionRetry,
    setServerNotice,
    noticeParam,
    setDismissedNotice,
    t
  ])
  return {
    message: notice,
    action:
      actionError && actionRetry
        ? {
            label: t('common.retry', 'Retry'),
            onPress: () => {
              setActionError('')
              setActionRetry(null)
              actionRetry()
            }
          }
        : null
  }
}

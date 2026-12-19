import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import { useAppStore } from '@/store'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import { botSidebarVirtualScrollers } from './bot-sidebar-virtual-scroll'
import { unfoldBotFolder } from './bot-folder-storage'
import type { useBotsSidebarReveal } from './bots-sidebar-reveal'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

/** A rename asked for from outside the row (the folded preview): unfold, scroll to and edit it. */
export function useBotSidebarRename(
  listRef: RefObject<HTMLDivElement | null>,
  entries: readonly BotSidebarSelectionEntry[],
  reveal: ReturnType<typeof useBotsSidebarReveal>,
  collapsed: boolean
) {
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null)
  const revealId = pendingRenameKey ?? reveal.request?.target.entryKey
  useLayoutEffect(() => {
    if (!revealId) {
      return undefined
    }
    let current = true
    unfoldBotFolder(revealId, () => current)
    return () => {
      current = false
    }
  }, [revealId])
  const handleRenameFromPreview = useCallback((entryKey: string) => {
    setPendingRenameKey(entryKey)
    const state = useAppStore.getState()
    if (state.collapsedGroups.has(BOTS_GROUP_KEY)) {
      state.toggleCollapsedGroup(BOTS_GROUP_KEY)
    }
  }, [])
  if (pendingRenameKey !== null && !entries.some((entry) => entry.id === pendingRenameKey)) {
    setPendingRenameKey(null)
  }
  useLayoutEffect(() => {
    if (!pendingRenameKey || collapsed || !listRef.current) {
      return
    }
    botSidebarVirtualScrollers.get(listRef.current)?.(pendingRenameKey)
  }, [pendingRenameKey, collapsed, listRef])
  const renameProps = useCallback(
    (id: string) => ({
      beginRename: pendingRenameKey === id,
      onBeginRenameConsumed: () =>
        setPendingRenameKey((current) => (current === id ? null : current))
    }),
    [pendingRenameKey]
  )
  return { revealId, handleRenameFromPreview, renameProps }
}

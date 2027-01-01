import { useCallback, useMemo, useState } from 'react'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import type { ChatChangesViewMode } from './chat-changes-projection'
import {
  buildChatDiffTimeline,
  EMPTY_CHAT_DIFF_TIMELINE,
  resolveChatDiffTimelineTurnKey
} from './chat-diff-timeline-model'

const EMPTY_FOLD_OVERRIDES: { tabId: string | null; map: ReadonlyMap<string, boolean> } = {
  tabId: null,
  map: new Map()
}

export function useChatDiffTimelineState({
  record,
  tabId,
  filterQuery,
  rootPath,
  viewMode
}: {
  record: ChatTurnDiffSessionRecord | null
  tabId: string | null
  filterQuery: string
  rootPath: string | null
  viewMode: ChatChangesViewMode
}) {
  const [foldOverridesState, setFoldOverridesState] = useState(EMPTY_FOLD_OVERRIDES)
  const foldOverrides =
    foldOverridesState.tabId === tabId ? foldOverridesState.map : EMPTY_FOLD_OVERRIDES.map
  const defaultOpenTurnKey = record?.turnOrder.at(-1) ?? null
  const [selection, setSelection] = useState<{
    turnKey: string | null
    focusSection: boolean
    request: number
  }>({ turnKey: null, focusSection: false, request: 0 })

  const setTurnOpen = useCallback(
    (turnKey: string, open?: boolean) => {
      setFoldOverridesState((current) => {
        const base = current.tabId === tabId ? current.map : EMPTY_FOLD_OVERRIDES.map
        const next = new Map(base)
        next.set(turnKey, open ?? !(base.get(turnKey) ?? turnKey === defaultOpenTurnKey))
        return { tabId, map: next }
      })
    },
    [defaultOpenTurnKey, tabId]
  )

  const toggleTurnSection = useCallback(
    (turnKey: string) => {
      setSelection((current) => ({ ...current, turnKey, focusSection: false }))
      setTurnOpen(turnKey)
    },
    [setTurnOpen]
  )

  const handleTimelineSelect = useCallback(
    (turnKey: string) => {
      setSelection((current) => ({
        turnKey,
        focusSection: true,
        request: current.request + 1
      }))
      setTurnOpen(turnKey, true)
    },
    [setTurnOpen]
  )

  const timeline = useMemo(
    () =>
      record && viewMode === 'by-turn'
        ? buildChatDiffTimeline(record, filterQuery, rootPath)
        : EMPTY_CHAT_DIFF_TIMELINE,
    [filterQuery, record, rootPath, viewMode]
  )

  return {
    foldOverrides,
    defaultOpenTurnKey,
    toggleTurnSection,
    timeline,
    timelineSelection: selection,
    timelineSelectedTurnKey: resolveChatDiffTimelineTurnKey(timeline.steps, selection.turnKey),
    handleTimelineSelect
  }
}

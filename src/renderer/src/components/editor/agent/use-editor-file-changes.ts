import { useEffect, useMemo, useRef } from 'react'
import { useStore } from 'zustand'
import { useAppStore } from '@/store'
import { chatChangeFileComparisonKey } from '@/store/native-chat/chat-turn-diffs-summary'
import { findChatDiffTabTitle } from '@/store/native-chat/chat-turn-diffs-focus'
import {
  useWorktreeChatTurnDiffRecords,
  type ChatTurnDiffSessionRecord
} from '@/store/native-chat/chat-turn-diffs-store'
import {
  nativeChatTurnDiffEditFile,
  type NativeChatTurnDiffFile
} from '../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { sameEditorHost, type EditorAgentSource } from './editor-agent-source'
import { MAX_RECENT_CHANGES, type RecentEditorChange } from './editor-change-history'

type ChatChange = {
  kind: 'chat'
  id: string
  record: ChatTurnDiffSessionRecord
  key: string
  file: NativeChatTurnDiffFile
  title: string
  turn: number
  prompt?: string
  timestamp: number
}

export function useEditorFileChanges(source: EditorAgentSource) {
  const records = useWorktreeChatTurnDiffRecords(source.worktreeId)
  const tabs = useAppStore((state) => state.unifiedTabsByWorktree[source.worktreeId])
  const history = useStore(source.history, (state) => state.entries)
  const live = useMemo(() => {
    const path = chatChangeFileComparisonKey(source.filePath)
    const root = chatChangeFileComparisonKey(source.root)
    const entries: ChatChange[] = []
    for (const record of records) {
      const context = record.fileLinkContext
      const tab = tabs?.find((item) => item.id === record.tabId || item.entityId === record.tabId)
      if (
        !context ||
        !tab ||
        !sameEditorHost(source, tab.executionHostId) ||
        context.runtimeEnvironmentId !== source.environmentId ||
        context.worktreeId !== source.worktreeId ||
        chatChangeFileComparisonKey(context.worktreePath) !== root
      ) {
        continue
      }
      const base = context.pathBase ?? source.root
      const title = findChatDiffTabTitle(tabs, record.tabId) ?? tab.label
      record.turnOrder.forEach((key, index) => {
        const file = record.turnDiffs
          .get(key)
          ?.files.find((item) => chatChangeFileComparisonKey(item.path, base) === path)
        if (file) {
          const meta = record.turnMetaByKey.get(key)
          entries.push({
            kind: 'chat',
            id: JSON.stringify([record.sessionId ?? record.tabId, key]),
            record,
            key,
            file,
            title,
            turn: meta?.turnNumber ?? index + 1,
            prompt: meta?.promptPreview,
            timestamp: meta?.timestamp ?? 0
          })
        }
      })
    }
    return entries.sort((a, b) => b.timestamp - a.timestamp || b.turn - a.turn)
  }, [source, tabs, records])

  const previous = useRef<{ source: EditorAgentSource; entries: ChatChange[] }>(undefined)
  useEffect(() => {
    const last = previous.current
    previous.current = { source, entries: live.slice(0, MAX_RECENT_CHANGES) }
    if (last?.source !== source) {
      return
    }
    const closed: RecentEditorChange[] = []
    let remaining = MAX_RECENT_CHANGES
    for (const { record, file, id, turn, title, timestamp } of last.entries) {
      if (!remaining) {
        break
      }
      if (tabs?.some((tab) => tab.id === record.tabId || tab.entityId === record.tabId)) {
        continue
      }
      // Keep only bounded file previews, releasing the transcript, tool arguments and prompt.
      const patches = file.edits
        .slice(-remaining)
        .map(nativeChatTurnDiffEditFile)
        .filter((patch) => patch !== undefined)
      remaining -= Math.max(1, patches.length)
      closed.push({
        kind: 'closed',
        id,
        turn,
        title,
        timestamp,
        patches,
        added: file.added,
        removed: file.removed
      })
    }
    if (closed.length) {
      source.history.getState().record(closed)
    }
  }, [source, live, tabs])

  return useMemo(() => {
    const active = new Set(live.map((entry) => entry.id))
    return [...live, ...history.filter((entry) => !active.has(entry.id))].sort(
      (a, b) => b.timestamp - a.timestamp
    )
  }, [live, history])
}

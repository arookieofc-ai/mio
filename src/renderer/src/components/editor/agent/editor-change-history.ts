import { createStore } from 'zustand/vanilla'
import type { NativeChatEditFile } from '../../../../../shared/native-chat/tools/native-chat-edit-model'

export const MAX_RECENT_CHANGES = 12

export type RecentEditorChange = {
  id: string
  title: string
  timestamp: number
} & (
  | { kind: 'inline'; before: string; after: string; line: number }
  | { kind: 'closed'; turn: number; patches: NativeChatEditFile[]; added: number; removed: number }
)

// Scoped to the editor view so a reopened workspace cannot inherit snippets from a previous host.
export function createEditorChangeHistory() {
  return createStore<{
    entries: RecentEditorChange[]
    record: (entries: RecentEditorChange[]) => void
  }>((set) => ({
    entries: [],
    record(entries) {
      set((state) => {
        const ids = new Set(entries.map((entry) => entry.id))
        const recent = [...entries, ...state.entries.filter((entry) => !ids.has(entry.id))]
        recent.sort((a, b) => b.timestamp - a.timestamp)
        let remaining = MAX_RECENT_CHANGES
        const kept: RecentEditorChange[] = []
        for (const entry of recent) {
          if (!remaining) {
            break
          }
          if (entry.kind === 'closed') {
            const patches = entry.patches.slice(-remaining)
            kept.push({ ...entry, patches })
            remaining -= Math.max(1, patches.length)
          } else {
            kept.push(entry)
            remaining--
          }
        }
        return { entries: kept }
      })
    }
  }))
}

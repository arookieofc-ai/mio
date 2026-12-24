import { EditorSelection, type ChangeDesc, type SelectionRange } from '@codemirror/state'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

// Anchors live with their CodeMirror view. Drafts keep only an opaque key and the quoted snapshot.
export function createEditorLiveRanges() {
  const ranges = new Map<string, SelectionRange>()
  const listeners = new Set<() => void>()
  return {
    track({ from, to }: { from: number; to: number }) {
      if (ranges.size >= 128) {
        const oldest = ranges.keys().next().value
        if (oldest) {
          ranges.delete(oldest)
        }
      }
      const key = createNonSecureContextUuid()
      ranges.set(key, EditorSelection.range(from, to))
      return key
    },
    get: (key: string) => ranges.get(key),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    update(changes: ChangeDesc) {
      if (!changes.empty) {
        for (const [key, range] of ranges) {
          const mapped = range.map(changes)
          if (
            (!range.empty && mapped.empty) ||
            changes.touchesRange(range.from, range.to) === 'cover'
          ) {
            ranges.delete(key)
          } else {
            ranges.set(key, mapped)
          }
        }
      }
      listeners.forEach((listener) => listener())
    }
  }
}

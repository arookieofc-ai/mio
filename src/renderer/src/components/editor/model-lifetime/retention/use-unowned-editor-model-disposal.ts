import { useEffect } from 'react'
import { editorModelRegistry } from '@/lib/editor/monaco/editor-model-registry'
import { disposeUnattachedMonacoModelPaths } from '../../diff/monaco-view/diff-monaco-model-disposal'

/** Why: a view with no open tab to close, such as a compare dialog's diff, keeps its models after
 * the editor detaches, so its unmount disposes them once unattached. */
export function useUnownedEditorModelDisposal(
  modelPaths: readonly string[],
  unowned: boolean
): void {
  useEffect(() => {
    if (!unowned) {
      return
    }
    return () => {
      // Deferred: the editor detaches after this cleanup, and a remount on the same paths attaches first.
      setTimeout(() => {
        const registry = editorModelRegistry.get()
        if (registry) {
          disposeUnattachedMonacoModelPaths(registry, modelPaths)
        }
      }, 0)
    }
  }, [modelPaths, unowned])
}

import { StateEffect, StateField } from '@codemirror/state'
import { ViewPlugin } from '@codemirror/view'
import { useAppStore } from '@/store'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { createCoalescingKeyedRunner } from '../../../../../shared/concurrency/coalescing-keyed-runner'
import { outlineSymbols, type EditorOutlineSymbol } from './editor-outline-symbols'
import {
  isDocumentViewPairingCurrent,
  queryOpenIdeaDocumentView,
  type DocumentViewPairing
} from './openidea-document-view-query'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import { localSourceIndex } from './local-source-index'
import { syntaxTreeAvailable } from '@codemirror/language'

type EditorOutline = {
  roots: readonly EditorOutlineSymbol[]
  pairing?: DocumentViewPairing
}

const setOutline = StateEffect.define<EditorOutline | null>()
export const editorOutline = StateField.define<EditorOutline | null>({
  create: () => null,
  update(current, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setOutline)) {
        return effect.value
      }
    }
    return tr.docChanged ? null : current
  }
})

export function openIdeaEditorOutline(document: OpenIdeaEditorDocument) {
  return [
    editorOutline,
    ViewPlugin.define((view) => {
      const run = createCoalescingKeyedRunner<void>()
      const shouldLoad = (settings: ReturnType<typeof useAppStore.getState>['settings']) =>
        settings?.editorSymbolBreadcrumbs !== false ||
        settings.editorStickyScroll !== false ||
        settings.editorUsageHints === true
      let enabled = shouldLoad(useAppStore.getState().settings)
      let visible = view.inView
      let automatic = document.automatic
      let generation = 0
      let timer: ReturnType<typeof setTimeout> | undefined

      function refresh() {
        const ticket = ++generation
        clearTimeout(timer)
        const doc = view.state.doc
        const current = () =>
          ticket === generation && enabled && view.inView && view.state.doc === doc
        if (view.state.field(editorOutline)) {
          queueMicrotask(() => {
            if (ticket === generation && view.state.field(editorOutline)) {
              view.dispatch({ effects: setOutline.of(null) })
            }
          })
        }
        if (!enabled || !visible) {
          return
        }
        timer = setTimeout(() => {
          void run('editor', 'outline', async () => {
            const result = automatic
              ? await queryOpenIdeaDocumentView(
                  document,
                  doc,
                  { kind: 'outline', background: true },
                  current
                ).catch(() => null)
              : null
            if (!current()) {
              return
            }
            const roots =
              result?.reply?.kind === 'outline' && result.reply.items.length
                ? outlineSymbols(doc, result.reply.items)
                : (localSourceIndex(view.state)?.roots ?? [])
            view.dispatch({ effects: setOutline.of({ roots, pairing: result?.pairing }) })
          }).catch(() => {})
        }, 350)
      }

      const unsubscribe = useAppStore.subscribe((state) => {
        const next = shouldLoad(state.settings)
        if (enabled !== next) {
          enabled = next
          refresh()
        }
      })
      const stopWatchingPairing = onRuntimeEnvironmentRevisionsPublished(() => {
        const outline = view.state.field(editorOutline)
        if (!outline?.pairing || !isDocumentViewPairingCurrent(outline.pairing)) {
          refresh()
        }
      })
      refresh()
      return {
        update(update) {
          if (
            update.docChanged ||
            visible !== view.inView ||
            automatic !== document.automatic ||
            (!syntaxTreeAvailable(update.startState) && syntaxTreeAvailable(update.state))
          ) {
            automatic = document.automatic
            visible = view.inView
            refresh()
          }
        },
        destroy() {
          generation++
          clearTimeout(timer)
          unsubscribe()
          stopWatchingPairing()
        }
      }
    })
  ]
}

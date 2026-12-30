import { Compartment, type Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import { useAppStore } from '@/store'
import {
  languageServiceLimits,
  languageServiceMode
} from '../../../../../shared/editor/language-service-mode'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'

export function currentLanguageServiceMode() {
  return languageServiceMode(useAppStore.getState().settings?.editorLanguageServiceMode)
}

export function languageServiceActivity(
  document: OpenIdeaEditorDocument,
  automaticFeatures: Extension,
  attach: (view: EditorView) => {
    refresh: () => void
    update: (update: ViewUpdate) => void
    destroy: () => void
  }
): Extension {
  const features = new Compartment()
  return [
    features.of([]),
    ViewPlugin.define((view) => {
      let mode = currentLanguageServiceMode()
      const owner = view.dom.ownerDocument
      let visible = false
      let disposed = false
      let editing = false
      let idle: ReturnType<typeof setTimeout> | undefined
      document.automatic = false
      const sync = attach(view)
      function configure() {
        const active =
          visible && !owner.hidden && (mode === 'full' || (mode === 'smart' && editing))
        document.setWarm(active && mode === 'full')
        if (active === document.automatic) {
          return
        }
        document.automatic = active
        queueMicrotask(() => {
          if (!disposed && document.automatic === active) {
            view.dispatch({ effects: features.reconfigure(active ? automaticFeatures : []) })
          }
        })
      }
      function refreshVisibility() {
        configure()
        sync.refresh()
      }
      // CodeMirror may skip view updates while a pane is display:none.
      const observer =
        typeof IntersectionObserver === 'function'
          ? new IntersectionObserver((entries) => {
              const entry = entries.at(-1)
              if (!disposed && entry && visible !== entry.isIntersecting) {
                visible = entry.isIntersecting
                refreshVisibility()
              }
            })
          : undefined
      if (observer) {
        observer.observe(view.dom)
      } else {
        visible = view.inView
      }
      owner.addEventListener('visibilitychange', refreshVisibility)
      const unsubscribe = useAppStore.subscribe((state, prev) => {
        if (
          state.settings?.editorLanguageServiceMode === prev.settings?.editorLanguageServiceMode
        ) {
          return
        }
        mode = currentLanguageServiceMode()
        if (mode === 'light') {
          editing = false
          clearTimeout(idle)
        }
        configure()
        void document.renew().catch(() => {})
        sync.refresh()
      })
      configure()
      sync.refresh()
      return {
        update(update) {
          const changed = !observer && visible !== view.inView
          if (changed) {
            visible = view.inView
          }
          if (
            mode !== 'light' &&
            update.docChanged &&
            update.transactions.some(
              (tr) =>
                tr.isUserEvent('input') ||
                tr.isUserEvent('delete') ||
                tr.isUserEvent('undo') ||
                tr.isUserEvent('redo')
            )
          ) {
            editing = true
            clearTimeout(idle)
            idle = setTimeout(() => {
              editing = false
              configure()
              if (!document.automatic) {
                sync.refresh()
              }
            }, languageServiceLimits.smart.idleMs)
          }
          configure()
          sync.update(update)
          if (changed) {
            sync.refresh()
          }
        },
        destroy() {
          disposed = true
          clearTimeout(idle)
          observer?.disconnect()
          owner.removeEventListener('visibilitychange', refreshVisibility)
          unsubscribe()
          sync.destroy()
        }
      }
    })
  ]
}

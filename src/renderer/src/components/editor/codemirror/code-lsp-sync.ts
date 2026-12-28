import { resolveEditorHost, type OpenIdeaEditorContext } from './openidea-editor-route'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import type { Extension, Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { syntaxTreeAvailable } from '@codemirror/language'
import { translate } from '@/i18n/i18n'
import { currentLanguageServiceMode, languageServiceActivity } from './language-service-activity'
import { cacheFileSymbols, forgetFileSymbols } from './open-file-symbols'
import { localSourceIndex } from './local-source-index'
import { setDiagnostics, type Diagnostic as LintDiagnostic } from '@codemirror/lint'
import type { CodeDiagnostic } from '@/store/code-intelligence/code-intelligence-types'
import {
  installCodeLspEventListeners,
  registerLiveCodeBufferReader,
  useCodeIntelligenceStore
} from '@/store/code-intelligence/use-code-intelligence-store'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import { registerEditorSaveDocumentSync } from '../save/transforms/editor-save-document-sync'
import { codeMirrorFileText } from './codemirror-file-format'
import { configuredLanguageServerId } from '@/store/code-intelligence/language-server-selection'

const DID_CHANGE_DEBOUNCE_MS = 250

function lineColToClampedOffset(view: EditorView, line1: number, col1: number): number {
  const doc = view.state.doc
  const clampedLine = Math.min(Math.max(1, line1), doc.lines)
  const line = doc.line(clampedLine)
  const offset = Math.min(line.from + Math.max(0, col1 - 1), line.to)
  return Math.max(0, Math.min(offset, doc.length))
}

function toLintDiagnostics(view: EditorView, items: readonly CodeDiagnostic[]): LintDiagnostic[] {
  const docLen = view.state.doc.length
  return items.map((d) => {
    let from = lineColToClampedOffset(view, d.line, d.column)
    let to = lineColToClampedOffset(view, d.endLine, d.endColumn)
    if (to < from) {
      to = from
    }
    if (from === to && docLen > 0) {
      if (to < view.state.doc.lineAt(from).to) {
        to += 1
      } else if (from > view.state.doc.lineAt(from).from) {
        from -= 1
      }
    }
    const sourcePrefix = d.source ? `[${d.source}${d.code ? ` ${d.code}` : ''}] ` : ''
    return {
      from,
      to,
      severity: d.severity,
      message: `${sourcePrefix}${d.message}`,
      markClass: d.deprecated
        ? 'cm-lsp-deprecated'
        : d.unnecessary
          ? 'cm-lsp-unnecessary'
          : undefined
    }
  })
}

export function notifyLspDidSave(ctx: OpenIdeaEditorContext, text: string): void {
  if (!isTauriNativeHost() || resolveEditorHost(ctx)?.kind !== 'local') {
    return
  }
  void invokeNative('mio_lsp_did_save', { filePath: ctx.filePath, text }).catch(() => {})
}

export type CodeLspSyncParams = OpenIdeaEditorContext & {
  fileId: string
  fileKey: string
  language: string
}

export function createCodeLspSyncExtension(
  getParams: () => CodeLspSyncParams,
  document: OpenIdeaEditorDocument,
  automaticFeatures: Extension = []
): Extension {
  installCodeLspEventListeners()

  return languageServiceActivity(document, automaticFeatures, (view) => {
    const { filePath, fileKey, fileId, workspaceRoot, language } = getParams()
    const unregisterBuffer =
      resolveEditorHost(getParams())?.kind === 'local'
        ? registerLiveCodeBufferReader(fileId, () => codeMirrorFileText(view.state))
        : undefined
    const unregisterSaveSync = registerEditorSaveDocumentSync(fileId, async (text) => {
      const doc = view.state.doc
      if (view.state.readOnly || doc.toString() !== text) {
        return false
      }
      return Boolean(await document.editTarget(doc))
    })
    let timer: ReturnType<typeof setTimeout> | null = null
    let disposed = false
    let checking = false
    let refreshQueued = false
    let nativeDoc: Text | undefined
    let generation = 0

    const closeNative = (): void => {
      if (!nativeDoc) {
        return
      }
      nativeDoc = undefined
      void invokeNative('mio_lsp_did_close', {
        filePath,
        mode: currentLanguageServiceMode()
      }).catch(() => {})
    }

    const present = (lintDiags: LintDiagnostic[], doc = view.state.doc): void => {
      if (disposed || !view.dom.isConnected) {
        return
      }
      const ticket = generation
      requestAnimationFrame(() => {
        if (!disposed && generation === ticket && view.dom.isConnected && doc === view.state.doc) {
          view.dispatch(setDiagnostics(view.state, lintDiags))
        }
      })
    }

    const pushCurrentDiagnostics = (items: readonly CodeDiagnostic[]) => {
      present(toLintDiagnostics(view, items))
    }
    const readDiagnostics = async (): Promise<void> => {
      const doc = view.state.doc
      const ticket = generation
      if (!document.automatic) {
        closeNative()
      }
      if (!view.inView || view.composing) {
        return
      }
      cacheFileSymbols(getParams(), view.state)
      const syntax = localSourceIndex(view.state)
      const showLocal = () =>
        present(
          (syntax?.errors ?? []).map(({ from, to }) => ({
            from,
            to,
            severity: 'warning',
            source: 'CodeMirror',
            message: translate('ideResources.syntaxError', 'Check the syntax here.')
          })),
          doc
        )
      if (!document.automatic) {
        showLocal()
        return
      }
      const items = await document.diagnostics(doc)
      if (disposed || ticket !== generation || doc !== view.state.doc || !document.automatic) {
        return
      }
      if (items) {
        closeNative()
        if (items.length) {
          pushCurrentDiagnostics(items)
        } else {
          showLocal()
        }
        return
      }
      showLocal()
      if (!isTauriNativeHost() || resolveEditorHost(getParams())?.kind !== 'local') {
        closeNative()
        return
      }
      const command = nativeDoc ? 'mio_lsp_did_change' : 'mio_lsp_did_open'
      nativeDoc = doc
      await invokeNative(command, {
        filePath,
        workspaceRoot,
        language,
        serverId: configuredLanguageServerId(language, filePath),
        text: doc.toString(),
        mode: currentLanguageServiceMode()
      }).catch(() => {
        closeNative()
      })
    }
    const refreshDiagnostics = async (): Promise<void> => {
      if (checking) {
        refreshQueued = true
        return
      }
      checking = true
      try {
        await readDiagnostics()
      } finally {
        checking = false
        const queued = refreshQueued
        refreshQueued = false
        if (queued && !disposed && timer === null) {
          void refreshDiagnostics()
        }
      }
    }
    const unsubDiagnostics = useCodeIntelligenceStore.subscribe((state, prev) => {
      if (
        document.automatic &&
        nativeDoc === view.state.doc &&
        state.diagnosticsByFile[fileKey] !== prev.diagnosticsByFile[fileKey]
      ) {
        pushCurrentDiagnostics(state.diagnosticsByFile[fileKey] ?? [])
      }
    })

    function schedule() {
      generation++
      if (timer !== null) {
        clearTimeout(timer)
      }
      timer = setTimeout(() => {
        timer = null
        if (!disposed) {
          void refreshDiagnostics()
        }
      }, DID_CHANGE_DEBOUNCE_MS)
    }
    return {
      refresh: schedule,
      update(update) {
        if (update.docChanged) {
          forgetFileSymbols(fileId)
          document.record(update.startState.doc, update.state.doc, update.changes)
          schedule()
        } else if (!syntaxTreeAvailable(update.startState) && syntaxTreeAvailable(update.state)) {
          schedule()
        }
      },
      destroy() {
        disposed = true
        document.close()
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        unregisterBuffer?.()
        unregisterSaveSync()
        unsubDiagnostics()
        closeNative()
      }
    }
  })
}

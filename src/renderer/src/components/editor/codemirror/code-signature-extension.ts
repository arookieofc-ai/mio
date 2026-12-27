import { StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  ViewPlugin,
  showTooltip,
  type EditorView,
  type Tooltip,
  type ViewUpdate
} from '@codemirror/view'
import type { CodeSignatureHelp } from '@/store/code-intelligence/code-intelligence-types'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import { resolveEditorHost } from './openidea-editor-route'
import type { CodeIntelligenceContext } from './code-intelligence-extension'
import { posToLineCol } from './code-navigation-actions'
import { configuredLanguageServerId } from '@/store/code-intelligence/language-server-selection'

const setSignatureEffect = StateEffect.define<{ pos: number; help: CodeSignatureHelp } | null>()

function buildSignatureDom(help: CodeSignatureHelp): HTMLElement {
  const sigIdx = Math.min(Math.max(0, help.activeSignature), help.signatures.length - 1)
  const sig = help.signatures[sigIdx]
  const dom = document.createElement('div')
  dom.className = 'cm-lsp-signature'

  const labelEl = document.createElement('div')
  labelEl.className = 'cm-lsp-signature-label'
  const activeParam = sig.parameters[help.activeParameter]
  if (activeParam) {
    const matchIdx = sig.label.indexOf(activeParam)
    if (matchIdx !== -1) {
      labelEl.append(document.createTextNode(sig.label.slice(0, matchIdx)))
      const strong = document.createElement('span')
      strong.className = 'cm-lsp-signature-active'
      strong.textContent = activeParam
      labelEl.append(
        strong,
        document.createTextNode(sig.label.slice(matchIdx + activeParam.length))
      )
    } else {
      labelEl.textContent = sig.label
    }
  } else {
    labelEl.textContent = sig.label
  }
  dom.append(labelEl)

  if (sig.documentation) {
    const docEl = document.createElement('div')
    docEl.className = 'cm-lsp-hover-text'
    docEl.textContent = sig.documentation
    dom.append(docEl)
  }
  return dom
}

const signatureField = StateField.define<{ pos: number; help: CodeSignatureHelp } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setSignatureEffect)) {
        return e.value
      }
    }
    return value && tr.docChanged ? { ...value, pos: tr.changes.mapPos(value.pos) } : value
  },
  provide: (field) =>
    showTooltip.from(field, (val): Tooltip | null => {
      if (!val || val.help.signatures.length === 0) {
        return null
      }
      return {
        pos: val.pos,
        above: true,
        create: () => ({ dom: buildSignatureDom(val.help) })
      }
    })
})

export function createCodeSignatureHelpExtension(
  getContext: () => CodeIntelligenceContext,
  document?: OpenIdeaEditorDocument
): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | null = null
      requestSeq = 0
      tracking = false

      constructor(readonly view: EditorView) {}

      update(update: ViewUpdate): void {
        if (!update.docChanged && !update.selectionSet) {
          return
        }
        if (!this.tracking && update.transactions.some((tr) => tr.isUserEvent('input'))) {
          const head = update.state.selection.main.head
          update.changes.iterChanges((_from, _to, from, to, inserted) => {
            if (from < head && head <= to && /[(,]/u.test(inserted.sliceString(0, head - from))) {
              this.tracking = true
            }
          })
        }
        if (!this.tracking) {
          return
        }
        if (this.timer) {
          clearTimeout(this.timer)
        }
        const seq = ++this.requestSeq
        const pos = update.state.selection.main.head
        const doc = update.state.doc
        this.timer = setTimeout(() => {
          this.timer = null
          if (doc !== this.view.state.doc) {
            return
          }
          const ctx = getContext()
          const { line, column } = posToLineCol(this.view.state.doc, pos)
          const resolveHelp = async () => {
            const live = await document?.signature(doc, { line: line - 1, col: column - 1 })
            if (live !== undefined) {
              return live
            }
            if (!isTauriNativeHost() || resolveEditorHost(ctx)?.kind !== 'local') {
              return null
            }
            return invokeNative<CodeSignatureHelp | null>('mio_lsp_signature_help', {
              filePath: ctx.filePath,
              workspaceRoot: ctx.workspaceRoot,
              language: ctx.language,
              serverId: configuredLanguageServerId(ctx.language, ctx.filePath),
              line,
              column,
              text: doc.toString()
            })
          }
          void resolveHelp()
            .then((help) => {
              if (
                seq !== this.requestSeq ||
                doc !== this.view.state.doc ||
                !this.view.dom.isConnected
              ) {
                return
              }
              this.tracking = Boolean(help?.signatures.length)
              this.view.dispatch({
                effects: setSignatureEffect.of(
                  help && help.signatures.length > 0 ? { pos, help } : null
                )
              })
            })
            .catch(() => {
              if (seq === this.requestSeq) {
                this.tracking = false
                this.view.dispatch({ effects: setSignatureEffect.of(null) })
              }
            })
        }, 120)
      }

      destroy(): void {
        this.requestSeq++
        if (this.timer) {
          clearTimeout(this.timer)
          this.timer = null
        }
      }
    }
  )

  return [signatureField, plugin]
}

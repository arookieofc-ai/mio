import { resolveEditorHost, type OpenIdeaEditorContext } from './openidea-editor-route'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import { createOpenIdeaCompletionSource } from './openidea-completion'
import { readEditorHover, withCompletionDocumentation } from './editor-documentation-source'
import type { OpenIdeaMarkup } from '../../../../../shared/rpc-contract/editor/openidea-params'
import { showCompletionUnavailable } from './openidea-completion-availability'
import type { Extension } from '@codemirror/state'
import { hoverTooltip, type EditorView } from '@codemirror/view'
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type {
  CodeCompletionItem,
  CodeDiagnostic
} from '@/store/code-intelligence/code-intelligence-types'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { useDebugSessionStore } from '@/store/debug/use-debug-session-store'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import { posToLineCol, wordAtPosition } from './code-navigation-actions'
import { localCompletions } from './open-file-symbols'
import { configuredLanguageServerId } from '@/store/code-intelligence/language-server-selection'

let modifierPressed = false

if (typeof window !== 'undefined') {
  const syncModifier = (e: KeyboardEvent): void => {
    modifierPressed = e.altKey || e.ctrlKey || e.metaKey
  }
  window.addEventListener('keydown', syncModifier, true)
  window.addEventListener('keyup', syncModifier, true)
  window.addEventListener('blur', () => {
    modifierPressed = false
  })
}

export type CodeIntelligenceContext = OpenIdeaEditorContext & {
  fileKey: string
  language: string
}

function findDiagnosticsAtPos(
  view: EditorView,
  items: readonly CodeDiagnostic[],
  pos: number
): CodeDiagnostic[] {
  const { line, column } = posToLineCol(view.state.doc, pos)
  return items.filter((d) => {
    if (line < d.line || line > d.endLine) {
      return false
    }
    if (line === d.line && column < d.column) {
      return false
    }
    if (line === d.endLine && column > Math.max(d.endColumn, d.column + 1)) {
      return false
    }
    return true
  })
}

function appendFormattedHoverContent(container: HTMLElement, markdown: string): void {
  const segments = markdown.split(/(```[\s\S]*?```)/g)
  for (const seg of segments) {
    const trimmed = seg.trim()
    if (!trimmed) {
      continue
    }
    if (trimmed.startsWith('```') && trimmed.endsWith('```')) {
      const inner = trimmed.slice(3, -3)
      const firstNewline = inner.indexOf('\n')
      const codeBody = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner
      const pre = document.createElement('pre')
      pre.className = 'cm-lsp-hover-code'
      pre.textContent = codeBody.trimEnd()
      container.append(pre)
    } else {
      const p = document.createElement('div')
      p.className = 'cm-lsp-hover-text'
      p.textContent = trimmed
      container.append(p)
    }
  }
}

function buildHoverDom(
  diags: readonly CodeDiagnostic[],
  hover: OpenIdeaMarkup | null
): HTMLElement {
  const root = document.createElement('div')
  root.className = 'cm-lsp-hover'

  for (const diag of diags) {
    const row = document.createElement('div')
    row.className = `cm-lsp-hover-diag cm-lsp-hover-diag-${diag.severity}`
    const badge = document.createElement('span')
    badge.className = 'cm-lsp-hover-diag-badge'
    badge.textContent = diag.severity.toUpperCase()
    const msg = document.createElement('span')
    msg.textContent = diag.source ? `[${diag.source}] ${diag.message}` : diag.message
    row.append(badge, msg)
    root.append(row)
  }

  if (hover?.value) {
    appendFormattedHoverContent(root, hover.value)
  }
  return root
}

export function createCodeIntelligenceExtension(
  getContext: () => CodeIntelligenceContext,
  ideDocument?: OpenIdeaEditorDocument
): Extension {
  return hoverTooltip(
    async (view, pos) => {
      if (modifierPressed || ideDocument?.automatic === false) {
        return null
      }
      if (useDebugSessionStore.getState().status === 'stopped') {
        return null
      }
      const ctx = getContext()
      const local = isTauriNativeHost() && resolveEditorHost(ctx)?.kind === 'local'
      const fileDiags =
        ideDocument?.cachedDiagnostics(view.state.doc) ??
        (local ? useCodeIntelligenceStore.getState().diagnosticsByFile[ctx.fileKey] : undefined) ??
        []
      const overlappingDiags = findDiagnosticsAtPos(view, fileDiags, pos)
      const word = wordAtPosition(view.state.doc, pos)

      const doc = view.state.doc
      const hover =
        word || overlappingDiags.length > 0
          ? await readEditorHover(ctx, ideDocument, doc, posToLineCol(doc, pos))
          : null
      if (view.state.doc !== doc) {
        return null
      }

      if (modifierPressed || useDebugSessionStore.getState().status === 'stopped') {
        return null
      }
      if (overlappingDiags.length === 0 && !hover?.value) {
        return null
      }
      const from = word?.from ?? pos
      const to = word?.to ?? pos
      return {
        pos: from,
        end: to,
        above: true,
        create: () => ({ dom: buildHoverDom(overlappingDiags, hover) })
      }
    },
    { hoverTime: 280 }
  )
}

function mapLspKindToCmType(kind: string): string {
  if (kind === 'enumMember') {
    return 'enum'
  }
  if (kind === 'typeAlias' || kind === 'struct') {
    return 'type'
  }
  if (kind === 'module' || kind === 'file') {
    return 'namespace'
  }
  return kind
}

function completionTrigger(context: CompletionContext, language: string): string | null {
  const before = context.state.sliceDoc(Math.max(0, context.pos - 128), context.pos)
  const character = before.slice(-1)
  if (/[./@]/.test(character) && !before.endsWith('..')) {
    return character
  }
  if (character === ':' || before.endsWith('->')) {
    return character
  }
  return language === 'java' && /@[\w$.]+\s*\($/.test(before) ? '(' : null
}

export function createCodeCompletionSource(
  getContext: () => CodeIntelligenceContext,
  ideDocument?: OpenIdeaEditorDocument
): (context: CompletionContext) => Promise<CompletionResult | null> {
  const openIdea = createOpenIdeaCompletionSource(ideDocument)
  return async (context) => {
    if (context.state.readOnly) {
      return null
    }
    const ctx = getContext()
    const word = context.matchBefore(/[\p{L}\p{N}\p{M}_$]+/u)
    const trigger = completionTrigger(context, ctx.language)
    if (!context.explicit && !word && !trigger) {
      return null
    }
    const local = () => localCompletions(ctx, context, word?.from ?? context.pos)
    if (!context.explicit && ideDocument?.automatic === false) {
      return local()
    }
    const result = await openIdea(ctx, context, word?.from ?? context.pos, trigger).catch(
      () => null
    )
    if (context.aborted) {
      return null
    }
    if (!result || (result !== 'legacy' && !('unavailable' in result))) {
      return result?.options.length ? result : local()
    }
    if (isTauriNativeHost() && (result === 'legacy' || result.allowNative)) {
      const { line, column } = posToLineCol(context.state.doc, context.pos)
      const items = await invokeNative<CodeCompletionItem[]>('mio_lsp_completion', {
        filePath: ctx.filePath,
        workspaceRoot: ctx.workspaceRoot,
        language: ctx.language,
        serverId: configuredLanguageServerId(ctx.language, ctx.filePath),
        line,
        column,
        triggerCharacter: trigger,
        text: context.state.doc.toString()
      }).catch(() => [])

      if (context.aborted) {
        return null
      }
      if (items.length > 0) {
        const from = word ? word.from : context.pos
        const options: Completion[] = items.map((item) => {
          const option = {
            label: item.label,
            type: mapLspKindToCmType(item.kind),
            detail: item.detail ?? undefined,
            apply: item.insertText ?? item.label
          }
          return item.documentation
            ? withCompletionDocumentation(option, async () => ({
                value: item.documentation ?? '',
                kind: 'markdown'
              }))
            : option
        })
        return { from, options, validFor: /^[\p{L}\p{N}_$]*$/u }
      }
    }
    if (result !== 'legacy' && context.explicit) {
      showCompletionUnavailable(result.unavailable, ctx.worktreeId, ctx.language)
    }
    return local()
  }
}

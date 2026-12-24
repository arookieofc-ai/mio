import { Prec, type Extension } from '@codemirror/state'
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view'
import type { OpenIdeaEditorContext } from './openidea-editor-route'
import { openIdeaInlayHints } from './openidea-inlay-hints'
import { openIdeaSemanticHighlighting } from './openidea-semantic-highlighting'
import { syntaxSelection } from './syntax-selection-extension'
import { openIdeaEditorOutline } from './openidea-editor-outline'
import { openIdeaUsageHints } from './openidea-usage-hints'
import { openIdeaBreadcrumbs } from './openidea-breadcrumbs'
import type { EditorBreadcrumbChannel } from './editor-breadcrumb-channel'
import { openIdeaDocumentOccurrences } from './openidea-document-occurrences'
import { editorDocumentationLifecycle } from './editor-documentation-surface'
import { navigationDocument } from './openidea-navigation'
import { replaceWithCompletion } from './openidea-completion'
import {
  createExpandLiveTemplate,
  createLiveTemplateSource
} from './editor-live-template-extension'
import { OpenIdeaEditorDocument } from './openidea-editor-document'
import { createEditorFileProblemsExtension } from './editor-file-problems'
import { createCodeLspSyncExtension } from './code-lsp-sync'
import {
  codeNavigationHistoryKeymap,
  createCodeNavigationExtension
} from './code-navigation-extension'
import { isOpenIdeaLibraryPath } from '../../../../../shared/editor/openidea-library-path'
import {
  createCodeCompletionSource,
  createCodeIntelligenceExtension
} from './code-intelligence-extension'
import { createEditorWhitespacePresentation } from './editor-whitespace-presentation'
import { workspaceEditHistoryExtension } from './workspace-edit-history-extension'
import { editorColumnSelection } from './editor-column-selection'
import { editorPostfixCompletion } from './editor-postfix-completion'
import { createCodeSignatureHelpExtension } from './code-signature-extension'

export type CodeIntelBundleContext = OpenIdeaEditorContext & {
  fileId: string
  fileKey: string
  viewId: string
  language: string
  readOnly: boolean
}

export function createCodeIntelExtensionBundle(
  interactive: boolean,
  getContext: () => CodeIntelBundleContext,
  breadcrumbs: EditorBreadcrumbChannel
): Extension[] {
  const baseExtensions: Extension[] = [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    foldGutter(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    search({ top: true }),
    keymap.of([
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...foldKeymap,
      ...closeBracketsKeymap,
      indentWithTab
    ])
  ]
  if (!interactive) {
    return [autocompletion(), ...baseExtensions]
  }
  const whitespace = createEditorWhitespacePresentation()
  if (isOpenIdeaLibraryPath(getContext().filePath)) {
    return [
      EditorView.contentAttributes.of({ tabindex: '0' }),
      codeNavigationHistoryKeymap,
      editorColumnSelection,
      whitespace,
      ...baseExtensions
    ]
  }
  const document = new OpenIdeaEditorDocument(getContext)
  return [
    editorColumnSelection,
    navigationDocument.of({ document, context: getContext }),
    createCodeLspSyncExtension(getContext, document, [
      openIdeaInlayHints(document),
      openIdeaSemanticHighlighting(document),
      openIdeaDocumentOccurrences(document),
      openIdeaUsageHints(document, getContext),
      createCodeSignatureHelpExtension(getContext, document)
    ]),
    createEditorFileProblemsExtension(getContext().viewId),
    openIdeaEditorOutline(document),
    openIdeaBreadcrumbs(breadcrumbs),
    syntaxSelection(document),
    createCodeNavigationExtension(getContext),
    createCodeIntelligenceExtension(getContext, document),
    editorDocumentationLifecycle,
    whitespace,
    workspaceEditHistoryExtension(getContext),
    autocompletion({
      override: [
        createCodeCompletionSource(getContext, document),
        createLiveTemplateSource(getContext),
        editorPostfixCompletion
      ]
    }),
    Prec.high(
      keymap.of([
        { key: 'Tab', run: replaceWithCompletion },
        { key: 'Tab', run: createExpandLiveTemplate(getContext) }
      ])
    ),
    ...baseExtensions
  ]
}

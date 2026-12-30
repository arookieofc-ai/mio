import type { Completion } from '@codemirror/autocomplete'
import type { Text } from '@codemirror/state'
import type { OpenIdeaMarkup } from '../../../../../shared/rpc-contract/editor/openidea-params'
import type { CodeHover } from '@/store/code-intelligence/code-intelligence-types'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import { resolveEditorHost, type OpenIdeaEditorContext } from './openidea-editor-route'
import type { OpenIdeaEditorDocument } from './openidea-editor-document'
import { configuredLanguageServerId } from '@/store/code-intelligence/language-server-selection'

type DocumentationLoader = () => Promise<OpenIdeaMarkup | null>
const documentationByCompletion = new WeakMap<Completion, DocumentationLoader>()

export function withCompletionDocumentation(
  completion: Completion,
  load: DocumentationLoader
): Completion {
  const option: Completion = {
    ...completion,
    info: async () => {
      const markup = await load()
      return markup?.value ? document.createTextNode(markup.value) : null
    }
  }
  documentationByCompletion.set(option, load)
  return option
}

export async function readCompletionDocumentation(completion: Completion) {
  const load = documentationByCompletion.get(completion)
  return load ? load() : null
}

export async function readEditorHover(
  context: OpenIdeaEditorContext & { language: string },
  ideDocument: OpenIdeaEditorDocument | undefined,
  doc: Text,
  position: { line: number; column: number }
): Promise<OpenIdeaMarkup | null> {
  const local = isTauriNativeHost() && resolveEditorHost(context)?.kind === 'local'
  const live = await ideDocument?.hover(doc, {
    line: position.line - 1,
    col: position.column - 1
  })
  if (live !== undefined) {
    return live?.contents ?? null
  }
  if (!local || resolveEditorHost(context)?.kind !== 'local') {
    return null
  }
  const hover = await invokeNative<CodeHover | null>('mio_lsp_hover', {
    filePath: context.filePath,
    workspaceRoot: context.workspaceRoot,
    language: context.language,
    serverId: configuredLanguageServerId(context.language, context.filePath),
    ...position,
    text: doc.toString()
  }).catch(() => null)
  return hover ? { value: hover.markdown, kind: 'markdown' } : null
}

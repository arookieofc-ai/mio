import {
  EditorContextData,
  EDITOR_CONTEXT_WAIT_MS,
  type EditorContextScope
} from '../../shared/rpc-contract/editor/editor-context'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'

export async function requestEditorContext(
  { client }: HandlerContext,
  worktree: string,
  scope: EditorContextScope,
  preflightRuntimeId?: string | null,
  mcpSession?: string
) {
  const response = await client.call<unknown>(
    'editor.context',
    { worktree, scope, mcpSession },
    { timeoutMs: EDITOR_CONTEXT_WAIT_MS + 10_000, preflightRuntimeId }
  )
  const data = EditorContextData.safeParse(response.result)
  if (!data.success || data.data.scope !== scope) {
    throw new RuntimeClientError(
      'runtime_error',
      'The workspace host returned an invalid editor response.'
    )
  }
  return { ...response, result: data.data }
}

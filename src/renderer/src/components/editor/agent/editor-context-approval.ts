import type {
  EditorContextEvent,
  EditorContextPayload
} from '../../../../../shared/rpc-contract/editor/editor-context'

type ContextRequest = Extract<EditorContextEvent, { kind: 'request' }>
export const EDITOR_APPROVAL_MS = 5 * 60_000

export function editorContextApproval(request: ContextRequest, data: EditorContextPayload) {
  const { sessionId, scope, via } = request
  if (!sessionId || scope !== data.scope) {
    return
  }
  const approved = JSON.stringify(data)
  const expires = Date.now() + EDITOR_APPROVAL_MS
  const matches = (snapshot: EditorContextPayload | null) =>
    Date.now() < expires && JSON.stringify(snapshot) === approved
  return {
    scope,
    matches,
    allows: (next: ContextRequest, snapshot: EditorContextPayload | null) =>
      next.sessionId === sessionId && next.via === via && next.scope === scope && matches(snapshot)
  }
}

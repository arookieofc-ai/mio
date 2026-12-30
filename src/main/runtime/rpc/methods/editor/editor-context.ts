import { randomUUID } from 'node:crypto'
import {
  EditorContextAnswer,
  EditorContextConnect,
  EditorContextRequest
} from '../../../../../shared/rpc-contract/editor/editor-context'
import { EditorContextChannels } from '../../../../editor/editor-context-channel'
import { isAgentRpcCaller } from '../../callers/rpc-caller-identity'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import { requireDesktopEditor, resolveOpenIdeaWorkspace } from './openidea-workspace'

const byRuntime = new WeakMap<RpcContext['runtime'], EditorContextChannels>()

function channels(ctx: RpcContext) {
  let entry = byRuntime.get(ctx.runtime)
  if (!entry) {
    entry = new EditorContextChannels()
    byRuntime.set(ctx.runtime, entry)
  }
  return entry
}

export const EDITOR_CONTEXT_METHODS = [
  defineStreamingMethod({
    name: 'editor.contextConnect',
    permission: 'workspace',
    params: EditorContextConnect,
    handler: async ({ worktree, expectedRoot }, ctx, emit) => {
      requireDesktopEditor(ctx)
      let disconnect = (): void => {}
      const stream = bindStructuredAgentSessionStream(ctx, `editor-context:${randomUUID()}`, () =>
        disconnect()
      )
      try {
        const owner = await resolveOpenIdeaWorkspace(ctx, worktree, expectedRoot)
        if (stream.isClosed()) {
          return
        }
        disconnect = channels(ctx).connect(owner, emit)
        emit({ kind: 'ready' })
      } catch (error) {
        stream.close()
        throw error
      }
    }
  }),
  defineMethod({
    name: 'editor.contextAnswer',
    permission: 'workspace',
    params: EditorContextAnswer,
    handler: async ({ worktree, id, data }, ctx) => {
      requireDesktopEditor(ctx)
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      return { accepted: channels(ctx).answer(owner, id, data) }
    }
  }),
  defineMethod({
    name: 'editor.context',
    permission: 'workspace',
    params: EditorContextRequest,
    handler: async ({ worktree, scope, mcpSession }, ctx) => {
      if (
        !ctx.caller ||
        !isAgentRpcCaller(ctx.caller) ||
        ctx.plugin ||
        ctx.clientKind === 'mobile'
      ) {
        throw new Error('Request editor context from the Mio CLI')
      }
      const workspace = await resolveOpenIdeaWorkspace(ctx, worktree)
      return channels(ctx).request(workspace, ctx.caller, scope, ctx.signal, mcpSession)
    }
  })
]

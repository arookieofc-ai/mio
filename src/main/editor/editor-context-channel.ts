import { randomUUID } from 'node:crypto'
import {
  EDITOR_CONTEXT_WAIT_MS,
  type EditorContextEvent,
  type EditorContextPayload,
  type EditorContextScope
} from '../../shared/rpc-contract/editor/editor-context'
import type { RpcCallerIdentity } from '../runtime/rpc/callers/rpc-caller-identity'

type Workspace = { worktreeId: string; root: string }
type Owner = Workspace & { caller: string }
type Request = {
  id: string
  scope: EditorContextScope
  finish: (data: EditorContextPayload | null) => void
}
type Channel = {
  owner: Owner
  emit: (event: EditorContextEvent) => void
  pending?: Request
  session?: { key: string; id: string }
}

const workspaceKey = ({ worktreeId, root }: Workspace) => JSON.stringify([worktreeId, root])

/** Only a live editor can answer the single pending request. No replies are cached. */
export class EditorContextChannels {
  private readonly channels = new Map<string, Channel>()

  connect(owner: Owner, emit: Channel['emit']) {
    const key = workspaceKey(owner)
    if (this.channels.has(key)) {
      throw new Error('Another editor is already taking requests for this workspace')
    }
    const channel: Channel = {
      owner,
      emit: (event) => {
        try {
          emit(event)
        } catch {
          disconnect()
        }
      }
    }
    this.channels.set(key, channel)
    const disconnect = () => {
      if (this.channels.get(key) === channel) {
        this.channels.delete(key)
        channel.pending?.finish(null)
      }
    }
    return disconnect
  }

  async request(
    workspace: Workspace,
    caller: RpcCallerIdentity,
    scope: EditorContextScope,
    signal?: AbortSignal,
    mcpSession?: string
  ) {
    const key = workspaceKey(workspace)
    const channel = this.channels.get(key)
    if (
      !channel ||
      (caller.kind !== 'local-cli' &&
        !(
          caller.kind === 'paired-device' &&
          caller.agent &&
          channel.owner.caller === caller.deviceId
        ))
    ) {
      throw new Error('Enable context requests in the Mio editor for this workspace first')
    }
    if (channel.pending) {
      throw new Error('An editor request is already awaiting approval')
    }
    signal?.throwIfAborted()
    // Only send the editor a channel-local handle, never the stdio server's private nonce.
    const sessionKey = mcpSession && JSON.stringify([caller.kind, mcpSession])
    if (channel.session?.key !== sessionKey) {
      channel.session = sessionKey ? { key: sessionKey, id: randomUUID() } : undefined
    }
    const id = randomUUID()
    return new Promise<EditorContextPayload>((resolve, reject) => {
      const deny = () => finish(null)
      const timer = setTimeout(deny, EDITOR_CONTEXT_WAIT_MS)
      const finish = (data: EditorContextPayload | null) => {
        if (channel.pending?.id !== id) {
          return
        }
        channel.pending = undefined
        clearTimeout(timer)
        signal?.removeEventListener('abort', deny)
        if (
          data &&
          data.scope === scope &&
          !signal?.aborted &&
          this.channels.get(key) === channel
        ) {
          resolve(data)
        } else {
          reject(new Error('Editor context was not shared'))
        }
        if (this.channels.get(key) === channel) {
          channel.emit({ kind: 'done', id })
        }
      }
      channel.pending = { id, scope, finish }
      signal?.addEventListener('abort', deny, { once: true })
      channel.emit({
        kind: 'request',
        id,
        scope,
        sessionId: channel.session?.id,
        via: caller.kind === 'local-cli' ? 'local-cli' : 'paired-cli'
      })
    })
  }

  answer(owner: Owner, id: string, data: EditorContextPayload | null) {
    const channel = this.channels.get(workspaceKey(owner))
    const current = channel?.pending
    if (
      !current ||
      channel?.owner.caller !== owner.caller ||
      current.id !== id ||
      (data && data.scope !== current.scope)
    ) {
      return false
    }
    current.finish(data)
    return true
  }
}

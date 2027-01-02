import * as z from 'zod'
import { SidebarInputsReadResultSchema } from '../../../../src/shared/sidebar-list/feed/sidebar-inputs-feed-contract'
import type { SidebarFeedTransport } from '../../../../src/shared/sidebar-feed-client/sidebar-feed-reader'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import type { RpcResponse } from '../../transport/rpc/rpc-wire-types'
import type { UnvalidatedRpcRequestPort } from '../../transport/rpc/unvalidated-rpc-request-port'
import { hostReplyErrorTextOrFallback } from '../../transport/rpc/rpc-refusal-message'

// Only MIO_SIDEBAR_INPUTS=main pages read this feed; method_not_found or an older allowlist’s forbidden means the page is newer than the host.

export const sidebarInputsRead = deferredRpc.successOrSkip({
  name: 'sidebarInputs.read-or-skip',
  method: 'sidebarInputs.read',
  read: rpcResultVariant('sidebar-inputs', SidebarInputsReadResultSchema)
})

export const sidebarRepoIconsRead = deferredRpc.successOrSkip({
  name: 'sidebarInputs.repoIcons-or-skip',
  method: 'sidebarInputs.repoIcons',
  read: rpcResultVariant(
    'repo-icons',
    z.object({ icons: z.array(z.object({ id: z.string(), dataUrl: z.string().nullable() })) })
  )
})

export const setCollapsedWrite = deferredRpc.successOrSkip({
  name: 'ui.setCollapsed-or-skip',
  method: 'ui.setCollapsed',
  read: rpcResultVariant(
    'collapse-written',
    z.object({ collapsed: z.boolean(), applied: z.boolean() })
  )
})

export type HostMethodReply<Value> =
  | { kind: 'answered'; value: Value }
  | { kind: 'unavailable' }
  /** `message` is the host's own reason for a refusal, when it gave one. */
  | { kind: 'failed'; message?: string }

export function readHostMethodReply<Value>(
  reply: RpcResponse,
  interpret: (reply: RpcResponse) => { accepted: true; value: Value } | { accepted: false }
): HostMethodReply<Value> {
  if (!reply.ok) {
    if (isMobileMethodUnavailableError(reply.error.code, reply.error.message)) {
      return { kind: 'unavailable' }
    }
    const message = hostReplyErrorTextOrFallback(reply.error.message, '')
    return message ? { kind: 'failed', message } : { kind: 'failed' }
  }
  try {
    const verdict = interpret(reply)
    return verdict.accepted ? { kind: 'answered', value: verdict.value } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

export function hostSidebarFeedTransport(client: UnvalidatedRpcRequestPort): SidebarFeedTransport {
  return async (params) => {
    const read = readHostMethodReply(
      await sidebarInputsRead.request(client, params),
      sidebarInputsRead.interpret
    )
    return read.kind === 'answered' ? { kind: 'answered', reply: read.value } : read
  }
}

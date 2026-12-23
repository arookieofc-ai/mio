import { type RpcContext, InvalidArgumentError } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'

export function requireWslDesktop(context: RpcContext): void {
  if (context.localDesktop !== true || process.platform !== 'win32') {
    throw new InvalidArgumentError('This operation requires the local Windows desktop.')
  }
}

export function wslMoveSubscriptionId(context: RpcContext): string {
  return `wslMove:${context.connectionId}`
}

export function subscribeWslDesktop(
  context: RpcContext,
  name: string,
  listen: () => () => void
): void {
  requireWslDesktop(context)
  let dispose = (): void => {}
  const subscription = bindStructuredAgentSessionStream(
    context,
    name === 'wslMove'
      ? wslMoveSubscriptionId(context)
      : `${name}:${context.connectionId}:${context.requestId}`,
    () => dispose()
  )
  if (subscription.isClosed()) {
    return
  }
  try {
    dispose = listen()
    if (subscription.isClosed()) {
      dispose()
    }
  } catch (error) {
    subscription.close()
    throw error
  }
}

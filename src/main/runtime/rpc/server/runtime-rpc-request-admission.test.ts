import type { MioRuntimeService } from '../../mio-runtime'
import type { RpcMessageContext } from '../transport'
import { describe, expect, it, vi } from 'vitest'
import { defineMethod } from '../core'
import { RuntimeRpcRequestAdmission } from './runtime-rpc-request-admission'

class TestRuntimeRpcRequestAdmission extends RuntimeRpcRequestAdmission {
  authTokenForTest(): string {
    return this.authToken
  }

  handleForTest(rawMessage: string, context: RpcMessageContext): Promise<unknown> {
    return this.handleMessage(rawMessage, context)
  }
}

describe('Unix runtime RPC request admission', () => {
  it.each([
    'project.architecture.knowledgeGraphAsk',
    'project.architecture.knowledgeGraphGenerate'
  ])('%s forwards disconnect aborts into the handler', async (method) => {
    const configureNotificationDismissalStore = vi.fn()
    const runtimeShape = {
      getRuntimeId: () => 'runtime-a',
      configureNotificationDismissalStore
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the transport test only needs runtime identity and initialization hooks.
    const runtime = runtimeShape as unknown as MioRuntimeService
    let handlerSignal: AbortSignal | undefined
    let resolveHandlerStarted: (() => void) | undefined
    const handlerStarted = new Promise<void>((resolve) => {
      resolveHandlerStarted = resolve
    })
    const server = new TestRuntimeRpcRequestAdmission({
      runtime,
      userDataPath: process.cwd(),
      methods: [
        defineMethod({
          name: method,
          permission: 'workspace',
          params: null,
          handler: (_params, context) => {
            handlerSignal = context.signal
            resolveHandlerStarted?.()
            const signal = context.signal
            if (!signal) {
              throw new Error('Expected Unix connection signal')
            }
            return new Promise<{ aborted: boolean }>((resolve) => {
              signal.addEventListener('abort', () => resolve({ aborted: true }), { once: true })
            })
          }
        })
      ]
    })
    const connection = new AbortController()
    const startKeepalive = vi.fn()
    const dispatch = server.handleForTest(
      JSON.stringify({
        id: `request-${method}`,
        authToken: server.authTokenForTest(),
        method
      }),
      { signal: connection.signal, startKeepalive }
    )

    await handlerStarted
    expect(handlerSignal).toBe(connection.signal)
    expect(startKeepalive).toHaveBeenCalledOnce()

    connection.abort()

    await expect(dispatch).resolves.toMatchObject({ ok: true, result: { aborted: true } })
    expect(handlerSignal?.aborted).toBe(true)
    expect(configureNotificationDismissalStore).toHaveBeenCalledOnce()
  })
})

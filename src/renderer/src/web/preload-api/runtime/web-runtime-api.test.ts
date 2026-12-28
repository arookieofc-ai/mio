import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionStatusSummary } from '../../../../../shared/agent-session/agent-session-wire'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { WebRuntimeSubscriptionCallbacks } from '../../runtime/client/web-runtime-subscription-contract'
import {
  installBrowserGlobals,
  writeStoredRuntimeEnvironment
} from '../../testing/web-preload-api-test-harness'

type CapturedSubscription = {
  method: string
  params: unknown
  callbacks: WebRuntimeSubscriptionCallbacks
  unsubscribe: ReturnType<typeof vi.fn>
}

function makeSummary(
  sessionId: string,
  overrides: Partial<AgentSessionStatusSummary> = {}
): AgentSessionStatusSummary {
  return {
    sessionId,
    workspaceId: 'repo::/worktree',
    agent: 'codex',
    status: 'working',
    latestPrompt: 'investigate missing spinner',
    hostExecutionOwned: true,
    hostExecutionPhase: 'ready',
    runtimePermission: null,
    updatedAt: 1_000,
    ...overrides
  }
}

describe('web runtime local subscription lifecycle', () => {
  const captured: CapturedSubscription[] = []

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetModules()
    captured.length = 0
    vi.doMock('../../runtime/client/web-runtime-client', () => ({
      WebRuntimeClient: class {
        subscribe(
          method: string,
          params: unknown,
          callbacks: WebRuntimeSubscriptionCallbacks
        ): Promise<{ unsubscribe: () => void; sendBinary: () => void }> {
          const unsubscribe = vi.fn()
          captured.push({ method, params, callbacks, unsubscribe })
          return Promise.resolve({ unsubscribe, sendBinary: () => {} })
        }

        call(): Promise<RuntimeRpcResponse<unknown>> {
          return Promise.resolve({
            id: 'call',
            ok: true,
            result: null,
            _meta: { runtimeId: 'runtime-local' }
          })
        }

        close(): void {}
      }
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.doUnmock('../../runtime/client/web-runtime-client')
  })

  it('reconnects local structured session status feed when the underlying websocket closes silently', async () => {
    const globals = installBrowserGlobals('Win32')
    writeStoredRuntimeEnvironment(globals.storage, 'local-proxy')
    const { createWebRuntimeApi } = await import('./web-runtime-api')
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this harness installs only the runtime surface under test.
    globals.window.api = { runtime: createWebRuntimeApi() } as unknown as typeof globals.window.api
    const { getStructuredAgentSessionStatusFeed } =
      await import('../../../runtime/native-chat/status/structured-agent-session-status-feed')

    const feed = getStructuredAgentSessionStatusFeed({ kind: 'local' })
    const release = feed.activate()
    await vi.advanceTimersByTimeAsync(0)
    expect(captured).toHaveLength(1)

    const first = captured[0]
    expect(first.method).toBe('agentSession.subscribeStatus')
    first.callbacks.onResponse({
      id: 'sub-1',
      ok: true,
      result: {
        type: 'snapshot',
        sessions: [
          makeSummary('session-stuck', { status: 'working', hostExecutionOwned: true }),
          makeSummary('session-missed', { status: null, hostExecutionOwned: undefined })
        ]
      },
      _meta: { runtimeId: 'runtime-local' }
    })

    expect(feed.getSessionObservation('session-stuck')).toBe('live')
    expect(feed.getSnapshot().get('session-stuck')?.hostExecutionOwned).toBe(true)
    expect(feed.getSnapshot().get('session-missed')?.status).toBeNull()

    // Dedicated websocket drops via WebRuntimeSubscriptionRegistry.handleInterrupted() (onClose only, no end frame).
    first.callbacks.onClose?.()

    expect(feed.getSessionObservation('session-stuck')).toBe('unverifiable')
    expect(feed.getSnapshot().get('session-stuck')?.hostExecutionOwned).toBeUndefined()

    await vi.advanceTimersByTimeAsync(250)
    expect(captured).toHaveLength(2)

    captured[1].callbacks.onResponse({
      id: 'sub-2',
      ok: true,
      result: {
        type: 'snapshot',
        sessions: [
          makeSummary('session-stuck', { status: 'idle', hostExecutionOwned: true }),
          makeSummary('session-missed', { status: 'working', hostExecutionOwned: true })
        ]
      },
      _meta: { runtimeId: 'runtime-local' }
    })

    expect(feed.getSessionObservation('session-missed')).toBe('live')
    expect(feed.getSnapshot().get('session-stuck')?.status).toBe('idle')
    expect(feed.getSnapshot().get('session-missed')?.status).toBe('working')
    expect(feed.getSnapshot().get('session-missed')?.hostExecutionOwned).toBe(true)

    release()
  })

  it('forwards local transport errors and close once without spurious end frames on unsubscribe or server end', async () => {
    const globals = installBrowserGlobals('Win32')
    writeStoredRuntimeEnvironment(globals.storage, 'local-proxy')
    const { createWebRuntimeApi } = await import('./web-runtime-api')
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this harness installs only the runtime surface under test.
    globals.window.api = { runtime: createWebRuntimeApi() } as unknown as typeof globals.window.api
    const { subscribeRuntimeRpc } =
      await import('../../../runtime/rpc/subscriptions/runtime-rpc-subscribe')

    const onEvent = vi.fn()
    const onError = vi.fn()
    const onClose = vi.fn()
    await subscribeRuntimeRpc({ kind: 'local' }, 'agentCliUpdate.subscribe', null, {
      onEvent,
      onError,
      onClose
    })
    expect(captured).toHaveLength(1)

    // Server end frame followed by transport close delivers end + onClose once.
    captured[0].callbacks.onResponse({
      id: 'sub-end',
      ok: true,
      result: { type: 'end' },
      _meta: { runtimeId: 'runtime-local' }
    })
    captured[0].callbacks.onClose?.()
    expect(onEvent).toHaveBeenCalledTimes(1)
    expect(onEvent).toHaveBeenCalledWith({ type: 'end' }, 'runtime-local')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()

    // Transport error emits ok:false once and suppresses any subsequent close.
    const onError2 = vi.fn()
    const onClose2 = vi.fn()
    await subscribeRuntimeRpc({ kind: 'local' }, 'accounts.subscribe', null, {
      onEvent: vi.fn(),
      onError: onError2,
      onClose: onClose2
    })
    captured[1].callbacks.onError?.({ code: 'unauthorized', message: 'token rejected' })
    captured[1].callbacks.onClose?.()
    expect(onError2).toHaveBeenCalledTimes(1)
    expect(onError2).toHaveBeenCalledWith({ code: 'unauthorized', message: 'token rejected' })
    expect(onClose2).not.toHaveBeenCalled()

    // Explicit unsubscribe suppresses synthetic end frames triggered during teardown.
    const onEvent3 = vi.fn()
    const onClose3 = vi.fn()
    const handle = await subscribeRuntimeRpc({ kind: 'local' }, 'accounts.subscribe', null, {
      onEvent: onEvent3,
      onError: vi.fn(),
      onClose: onClose3
    })
    handle.unsubscribe()
    captured[2].callbacks.onClose?.()
    expect(captured[2].unsubscribe).toHaveBeenCalledTimes(1)
    expect(onEvent3).not.toHaveBeenCalled()
    expect(onClose3).not.toHaveBeenCalled()
  })
})

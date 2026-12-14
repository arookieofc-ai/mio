import { describe, expect, it } from 'vitest'
import type { BrowserScreencastResult } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { RuntimeTerminalDriverState } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RpcBinarySender } from '../../rpc/transports/rpc-binary-sender'
import { RuntimeBrowserScreencastController } from './runtime-browser-screencast-controller'

type Deferred = {
  promise: Promise<void>
  resolve: () => void
}

function createDeferred(): Deferred {
  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

type FakeSession = {
  page: string
  subscriptionId: string
  stopCalled: boolean
  finishTeardown: () => void
  pushFrame: (label: string) => ReturnType<RpcBinarySender>
}

function createControllerHarness() {
  const drivers = new Map<string, RuntimeTerminalDriverState>()
  const cleanups = new Map<string, () => void | Promise<void>>()
  const startedSessions: FakeSession[] = []
  const deliveredFrames: { connectionId: string; label: string }[] = []
  let seq = 0

  const controller = new RuntimeBrowserScreencastController({
    getCommands: () => ({
      browserScreencast: async (params, stream) => {
        const page = params.page ?? 'default-page'
        const subscriptionId = `sub:${page}:${++seq}`
        const teardown = createDeferred()
        const sessionRecord: FakeSession = {
          page,
          subscriptionId,
          stopCalled: false,
          finishTeardown: () => teardown.resolve(),
          pushFrame: (label: string) => stream.sendBinary(new TextEncoder().encode(label))
        }
        startedSessions.push(sessionRecord)

        return {
          subscriptionId,
          ready: {
            type: 'ready',
            subscriptionId,
            browserPageId: page,
            format: 'jpeg',
            tab: {
              browserPageId: page,
              index: 0,
              url: `https://example.test/${page}`,
              title: page,
              active: true
            }
          },
          flushPendingFrame: () => {
            sessionRecord.pushFrame(`${page}:initial`)
          },
          session: {
            done: teardown.promise,
            stop: () => {
              sessionRecord.stopCalled = true
            },
            updateViewport: async () => {}
          }
        }
      }
    }),
    registerSubscriptionCleanup: (subscriptionId, cleanup) => {
      cleanups.set(subscriptionId, cleanup)
    },
    cleanupSubscription: (subscriptionId) => {
      cleanups.delete(subscriptionId)
    },
    getDriver: (browserPageId) => drivers.get(browserPageId) ?? { kind: 'desktop' },
    setDriver: (browserPageId, next) => {
      drivers.set(browserPageId, next)
    },
    notifyRemoteViewersChanged: () => {}
  })

  const startStream = (connectionId: string, page: string) => {
    const events: BrowserScreencastResult[] = []
    const ready = createDeferred()
    const sendBinary: RpcBinarySender = (bytes) => {
      deliveredFrames.push({ connectionId, label: new TextDecoder().decode(bytes) })
      return true
    }
    const done = controller.start(
      { worktree: 'id:wt-1', page, format: 'jpeg' },
      {
        connectionId,
        clientKind: 'mobile',
        sendBinary,
        emit: (event) => {
          events.push(event)
          if (event.type === 'ready') {
            ready.resolve()
          }
        }
      }
    )
    return { done, ready: ready.promise, events }
  }

  return { controller, startedSessions, deliveredFrames, startStream }
}

describe('RuntimeBrowserScreencastController connection ownership', () => {
  it('does not let a superseded start overwrite a newer connection owner (A -> B -> C)', async () => {
    const { startedSessions, deliveredFrames, startStream } = createControllerHarness()

    const a1 = startStream('conn-1', 'page-a')
    await a1.ready
    const sessionA1 = startedSessions[0]!

    // B pauses on A's teardown; C supersedes B while it is still paused.
    const b1 = startStream('conn-1', 'page-b')
    expect(sessionA1.stopCalled).toBe(true)
    const c1 = startStream('conn-1', 'page-c')

    deliveredFrames.length = 0
    sessionA1.finishTeardown()
    await a1.done

    // B was superseded by C and must never start, emit ready, or cancel C.
    expect(startedSessions.map((session) => session.page)).toEqual(['page-a', 'page-c'])
    expect(b1.events).toEqual([])
    expect(deliveredFrames).toEqual([])
    await b1.done

    await c1.ready
    const sessionC1 = startedSessions[1]!
    expect(sessionC1.page).toBe('page-c')
    expect(sessionC1.stopCalled).toBe(false)

    // Stale A cannot write late binary frames; live C still delivers frames.
    deliveredFrames.length = 0
    expect(sessionA1.pushFrame('page-a:late')).toBe(false)
    expect(sessionC1.pushFrame('page-c:live')).toBe(true)
    expect(deliveredFrames).toEqual([{ connectionId: 'conn-1', label: 'page-c:live' }])

    // C stays tracked as the connection owner so a subsequent switch cancels it cleanly.
    const d1 = startStream('conn-1', 'page-d')
    expect(sessionC1.stopCalled).toBe(true)

    sessionC1.finishTeardown()
    await d1.ready
    const sessionD1 = startedSessions[2]!
    expect(sessionD1.page).toBe('page-d')
    sessionD1.finishTeardown()
    await Promise.all([c1.done, d1.done])
  })

  it('rejects frames from a cancelled stream while its replacement takes over', async () => {
    const { startedSessions, deliveredFrames, startStream } = createControllerHarness()

    const a1 = startStream('conn-1', 'page-a')
    await a1.ready
    const sessionA1 = startedSessions[0]!

    const b1 = startStream('conn-1', 'page-b')
    expect(sessionA1.stopCalled).toBe(true)

    // A's teardown is still pending; in-flight frames from it must not reach the client.
    deliveredFrames.length = 0
    expect(sessionA1.pushFrame('page-a:late')).toBe(false)
    expect(deliveredFrames).toEqual([])

    sessionA1.finishTeardown()
    await a1.done
    await b1.ready
    const sessionB1 = startedSessions[1]!
    expect(sessionB1.page).toBe('page-b')

    deliveredFrames.length = 0
    expect(sessionB1.pushFrame('page-b:live')).toBe(true)
    expect(deliveredFrames).toEqual([{ connectionId: 'conn-1', label: 'page-b:live' }])

    sessionB1.finishTeardown()
    await b1.done
  })
})

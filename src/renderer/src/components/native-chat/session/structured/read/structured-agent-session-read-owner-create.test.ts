import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionSubscribeEvent } from '../../../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AppState } from '@/store/types'
import { NATIVE_CHAT_INITIAL_LIMIT } from '../../../viewport/history/native-chat-pagination'
import { getStructuredAgentSessionReadOwner } from './structured-agent-session-read-owner'
import { resetStructuredAgentSessionReadOwnersForTests } from './structured-agent-session-read-owner-registry'
import type { startStructuredAgentSessionReadTransport } from './structured-agent-session-read-transport'

type TransportOptions = Parameters<typeof startStructuredAgentSessionReadTransport>[0]

const transportMock = vi.hoisted((): { current: TransportOptions | null } => ({
  current: null
}))

vi.mock('./structured-agent-session-read-transport', () => ({
  startStructuredAgentSessionReadTransport: (options: TransportOptions) => {
    transportMock.current = options
    return {
      flush: () => {},
      dispose: () => {
        if (transportMock.current === options) {
          transportMock.current = null
        }
      },
      captureHistoryReadGuard: () => () => false
    }
  }
}))

const TARGET: RuntimeClientTarget = { kind: 'local' }
const EFFECTS = {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: transport start only reads settings from AppState.
  getState: () => ({ settings: {} }) as AppState,
  subscribeRetryNow: () => () => {},
  showsReplyText: true
}
const DEEP_COUNT = 350

function makeItems(count: number): AgentJournalRenderItem[] {
  return Array.from({ length: count }, (_, index) => {
    const sequence = index + 1
    return {
      itemId: `item-${sequence}`,
      revision: 1,
      sequence,
      observedAt: sequence * 1000,
      body: {
        kind: 'message',
        role: 'assistant',
        blocks: [{ type: 'text', text: `row ${sequence}` }]
      }
    }
  })
}

function loadDeepOwner(sessionId: string) {
  const owner = getStructuredAgentSessionReadOwner(sessionId, TARGET)
  const deactivate = owner.activate(EFFECTS)
  const snapshot: Extract<AgentSessionSubscribeEvent, { type: 'snapshot' }> = {
    type: 'snapshot',
    sessionId,
    fence: 1,
    page: {
      sessionId,
      epoch: 'epoch-1',
      fence: 1,
      direction: 'tail',
      items: makeItems(DEEP_COUNT),
      removedItemIds: [],
      submissions: [],
      window: {
        oldest: { epoch: 'epoch-1', sequence: 1 },
        newest: { epoch: 'epoch-1', sequence: DEEP_COUNT },
        nextCursor: { epoch: 'epoch-1', sequence: DEEP_COUNT }
      },
      liveCursor: { epoch: 'epoch-1', sequence: DEEP_COUNT },
      hasOlder: false,
      hasNewer: false
    }
  }
  transportMock.current?.applyEvent(snapshot, { opensSubscription: true })
  expect(owner.getSnapshot().state.items.length).toBe(DEEP_COUNT)
  return { owner, deactivate }
}

describe('structured read owner parked history retention', () => {
  afterEach(() => {
    transportMock.current = null
    resetStructuredAgentSessionReadOwnersForTests()
  })

  it('keeps loaded rows parked while readers are away and unparks on trim or release', () => {
    const { owner, deactivate } = loadDeepOwner('parked-session')
    owner.retainHistory()(true)
    deactivate()

    const reopened = getStructuredAgentSessionReadOwner('parked-session', TARGET)
    expect(owner.getSnapshot().state.items.length).toBe(DEEP_COUNT)
    expect(reopened).toBe(owner)

    const unparked = reopened.retainHistory()
    unparked()
    reopened.trimHistory()
    expect(reopened.getSnapshot().state.items.length).toBe(NATIVE_CHAT_INITIAL_LIMIT)
  })

  it('trims an unparked release to the initial window once the last reader left', () => {
    const { owner, deactivate } = loadDeepOwner('unparked-release')
    const release = owner.retainHistory()
    deactivate()
    release(false)

    expect(owner.getSnapshot().state.items.length).toBe(NATIVE_CHAT_INITIAL_LIMIT)
    expect(getStructuredAgentSessionReadOwner('unparked-release', TARGET)).toBe(owner)
  })

  it('ignores stale history release calls', () => {
    const { owner } = loadDeepOwner('stale-release')
    const firstRelease = owner.retainHistory()
    firstRelease(true)

    const secondRelease = owner.retainHistory()
    firstRelease(true)
    secondRelease()

    expect(owner.getSnapshot().state.items.length).toBe(DEEP_COUNT)
  })
})

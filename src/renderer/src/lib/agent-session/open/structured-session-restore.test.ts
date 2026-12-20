import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeRpcSuccess } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { useAppStore } from '@/store/index'
import { resetWebSessionTabsSyncTestState } from '@/runtime/web-session-tabs-sync/testing/web-session-tabs-sync.test-fixture'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import { refreshWebRuntimeSessionTabsSnapshot } from '@/runtime/web-session-tabs-sync/inventory/web-runtime-session-snapshot'
import { callRuntimeRpc, callRuntimeRpcResponse } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  beginStructuredAgentSessionTabClose,
  suppressCancelledStructuredSessionTabs
} from '@/runtime/native-chat/tab-retirement/structured-agent-session-tab-retirement'
import {
  hasStructuredAgentSessionLaunchCancellationTombstone,
  retireStructuredAgentSessionLaunchCancellationTombstone
} from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { openExistingStructuredSession } from './open-existing-structured-session'
import { refreshStructuredSessionTabs } from './structured-session-restore'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: vi.fn(),
  callRuntimeRpcResponse: vi.fn()
}))

vi.mock('@/runtime/rpc/compatibility/runtime-capability-proof', () => ({
  runtimeEnvironmentSupportsCapability: vi.fn(async () => true)
}))

vi.mock('@/runtime/local-structured-session-tabs-sync/inventory-refresh', () => ({
  refreshLocalStructuredSessionWorktreeTabs: vi.fn(async () => null)
}))

vi.mock('@/runtime/web-session-tabs-sync/inventory/web-runtime-session-snapshot', () => ({
  refreshWebRuntimeSessionTabsSnapshot: vi.fn(async () => undefined)
}))

const ENV = 'tauri-local-env'
const WT = 'repo::/worktree'
const SESSION_ID = 'sess-revealed-1'
const TAB_ID = `agent-session:${SESSION_ID}`

function emptySnapshot(snapshotVersion: number): RuntimeMobileSessionTabsResult {
  return {
    worktree: WT,
    publicationEpoch: 'epoch-1',
    snapshotVersion,
    activeGroupId: null,
    activeTabId: null,
    activeTabType: null,
    tabGroups: [],
    tabs: []
  }
}

function revealedSnapshot(snapshotVersion: number): RuntimeMobileSessionTabsResult {
  return {
    worktree: WT,
    publicationEpoch: 'epoch-1',
    snapshotVersion,
    activeGroupId: 'group-1',
    activeTabId: TAB_ID,
    activeTabType: 'agent-session',
    tabGroups: [{ id: 'group-1', activeTabId: TAB_ID, tabOrder: [TAB_ID] }],
    tabs: [
      {
        type: 'agent-session',
        id: TAB_ID,
        title: 'Codex',
        sessionId: SESSION_ID,
        agent: 'codex',
        isActive: true
      }
    ]
  }
}

function okRpcResponse<T>(result: T): RuntimeRpcSuccess<T> {
  return {
    id: 'rpc-1',
    ok: true,
    result,
    _meta: { runtimeId: 'runtime-1' }
  }
}

afterEach(() => {
  vi.clearAllMocks()
  retireStructuredAgentSessionLaunchCancellationTombstone(WT, SESSION_ID)
  resetWebSessionTabsSyncTestState()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('refreshStructuredSessionTabs & paired reveal open', () => {
  it('materializes a revealed chat tab from session.tabs.list on environment hosts without waiting for subscribeAll', async () => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    let revealed = false

    vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method) => {
      if (method === 'orchestration.partyLocation' || method === 'orchestration.partyOpen') {
        return { location: { kind: 'chat', sessionId: SESSION_ID, worktreeId: WT } }
      }
      if (method === 'agentSession.reveal') {
        revealed = true
        return { ok: true, sessionId: SESSION_ID, workspaceId: WT, agent: 'codex' }
      }
      return undefined
    })

    let listCalls = 0
    vi.mocked(callRuntimeRpcResponse).mockImplementation(async (_target, method) => {
      if (method === 'session.tabs.list') {
        listCalls += 1
        return okRpcResponse(revealed ? revealedSnapshot(listCalls + 1) : emptySnapshot(1))
      }
      return okRpcResponse(undefined)
    })

    const present = vi.fn()
    const outcome = await openExistingStructuredSession(
      { workspaceId: WT, sessionId: SESSION_ID },
      { target: { kind: 'environment', environmentId: ENV }, present }
    )

    expect(outcome).toBe('activated')
    expect(present).toHaveBeenCalledWith(
      'activated',
      expect.objectContaining({
        kind: 'opened',
        target: expect.objectContaining({
          worktreeId: WT,
          sessionId: SESSION_ID
        })
      })
    )
    expect(useAppStore.getState().unifiedTabsByWorktree[WT]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contentType: 'agent-session',
          entityId: SESSION_ID,
          executionHostId: `runtime:${ENV}`
        })
      ])
    )
    expect(callRuntimeRpcResponse).toHaveBeenCalledWith(
      { kind: 'environment', environmentId: ENV },
      'session.tabs.list',
      { worktree: `id:${WT}` },
      expect.any(Object)
    )
  })

  it('starts a fresh post-reveal list instead of joining a pre-reveal in-flight read', async () => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    let listCalls = 0
    let releasePreRevealList!: () => void
    const preRevealListGate = new Promise<void>((resolve) => {
      releasePreRevealList = resolve
    })

    const preRevealRead = refreshStructuredSessionTabs(
      WT,
      { kind: 'environment', environmentId: ENV },
      { sessionId: SESSION_ID }
    )

    vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method) => {
      if (method === 'orchestration.partyLocation' || method === 'orchestration.partyOpen') {
        return { location: { kind: 'chat', sessionId: SESSION_ID, worktreeId: WT } }
      }
      if (method === 'agentSession.reveal') {
        return { ok: true, sessionId: SESSION_ID, workspaceId: WT, agent: 'claude' }
      }
      return undefined
    })

    vi.mocked(callRuntimeRpcResponse).mockImplementation(async () => {
      listCalls += 1
      if (listCalls === 1) {
        await preRevealListGate
        return okRpcResponse(emptySnapshot(1))
      }
      return okRpcResponse({
        ...revealedSnapshot(2),
        tabs: [
          {
            type: 'agent-session',
            id: TAB_ID,
            title: 'Claude Code',
            sessionId: SESSION_ID,
            agent: 'claude',
            isActive: true
          }
        ]
      })
    })

    const present = vi.fn()
    const opening = openExistingStructuredSession(
      { workspaceId: WT, sessionId: SESSION_ID },
      { target: { kind: 'environment', environmentId: ENV }, present }
    )

    // Let pre-reveal seed finish with empty tabs so opening advances through reveal and post-reveal refresh.
    releasePreRevealList()
    await preRevealRead

    const outcome = await opening
    expect(outcome).toBe('activated')
    expect(listCalls).toBeGreaterThanOrEqual(2)
  })

  it('reaccepts current version on local hosts and refreshes full snapshot when sessionId is omitted', async () => {
    await refreshStructuredSessionTabs(WT, { kind: 'local' })
    expect(refreshLocalStructuredSessionWorktreeTabs).toHaveBeenCalledWith(WT, {
      reacceptCurrentVersion: true
    })

    await refreshStructuredSessionTabs(WT, { kind: 'environment', environmentId: ENV })
    expect(refreshWebRuntimeSessionTabsSnapshot).toHaveBeenCalledWith(ENV, WT, {
      acceptCurrentSnapshot: true,
      afterCurrentInFlight: true,
      isCurrent: undefined
    })
  })

  it('waits for an in-flight close and clears close intent when immediately reopening a paired chat', async () => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    const reopenedTabId = 'agent-chat-tab-v1-reopened-1'
    let finishClose!: () => void
    const closeGate = new Promise<void>((resolve) => {
      finishClose = resolve
    })
    const events: string[] = []
    let revealed = false

    vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method, _params, options) => {
      if (method === 'session.tabs.close') {
        events.push('close:start')
        await closeGate
        events.push('close:done')
        return { ok: true }
      }
      if (method === 'orchestration.partyLocation' || method === 'orchestration.partyOpen') {
        return { location: { kind: 'chat', sessionId: SESSION_ID, worktreeId: WT } }
      }
      if (method === 'agentSession.reveal') {
        options?.beforeSend?.()
        events.push('reveal')
        revealed = true
        return { ok: true, sessionId: SESSION_ID, workspaceId: WT, agent: 'codex' }
      }
      return undefined
    })

    vi.mocked(callRuntimeRpcResponse).mockImplementation(async (_target, method) => {
      if (method === 'session.tabs.list') {
        return okRpcResponse(
          revealed
            ? {
                ...revealedSnapshot(3),
                activeTabId: reopenedTabId,
                tabGroups: [
                  { id: 'group-1', activeTabId: reopenedTabId, tabOrder: [reopenedTabId] }
                ],
                tabs: [
                  {
                    type: 'agent-session',
                    id: reopenedTabId,
                    title: 'Codex',
                    sessionId: SESSION_ID,
                    agent: 'codex',
                    isActive: true
                  }
                ]
              }
            : emptySnapshot(1)
        )
      }
      return okRpcResponse(undefined)
    })

    beginStructuredAgentSessionTabClose({
      target: { kind: 'environment', environmentId: ENV },
      worktreeId: WT,
      sessionId: SESSION_ID,
      tabId: reopenedTabId,
      provisional: false,
      layoutOwner: useAppStore.getState()
    })

    const opening = openExistingStructuredSession(
      { workspaceId: WT, sessionId: SESSION_ID },
      { target: { kind: 'environment', environmentId: ENV }, present: vi.fn() }
    )

    // Let locate settle while session.tabs.close is still in flight; reveal must wait for it.
    await vi.waitFor(() => {
      expect(events).toEqual(['close:start'])
    })
    await Promise.resolve()
    expect(events).not.toContain('reveal')

    finishClose()

    const outcome = await opening
    expect(outcome).toBe('activated')
    expect(events).toEqual(['close:start', 'close:done', 'reveal'])
    expect(useAppStore.getState().unifiedTabsByWorktree[WT]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contentType: 'agent-session',
          entityId: SESSION_ID,
          executionHostId: `runtime:${ENV}`
        })
      ])
    )
  })

  it('retires a provisional launch cancellation tombstone before reveal publishes the tab', async () => {
    useAppStore.setState(useAppStore.getInitialState(), true)
    let revealed = false

    vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method, _params, options) => {
      if (method === 'session.tabs.close' || method === 'agentSession.close') {
        return { ok: true }
      }
      if (method === 'orchestration.partyLocation' || method === 'orchestration.partyOpen') {
        return { location: { kind: 'chat', sessionId: SESSION_ID, worktreeId: WT } }
      }
      if (method === 'agentSession.reveal') {
        options?.beforeSend?.()
        // Tombstone must already be retired before the host emits the reveal stream frame.
        expect(hasStructuredAgentSessionLaunchCancellationTombstone(WT, SESSION_ID)).toBe(false)
        revealed = true
        return { ok: true, sessionId: SESSION_ID, workspaceId: WT, agent: 'codex' }
      }
      return undefined
    })

    vi.mocked(callRuntimeRpcResponse).mockImplementation(async (_target, method) => {
      if (method === 'session.tabs.list') {
        const snapshot = revealed ? revealedSnapshot(2) : emptySnapshot(1)
        const filtered = suppressCancelledStructuredSessionTabs(snapshot, {
          kind: 'environment',
          environmentId: ENV
        })
        return okRpcResponse(filtered)
      }
      return okRpcResponse(undefined)
    })

    beginStructuredAgentSessionTabClose({
      target: { kind: 'environment', environmentId: ENV },
      worktreeId: WT,
      sessionId: SESSION_ID,
      provisional: true,
      layoutOwner: useAppStore.getState()
    })
    expect(hasStructuredAgentSessionLaunchCancellationTombstone(WT, SESSION_ID)).toBe(true)

    const outcome = await openExistingStructuredSession(
      { workspaceId: WT, sessionId: SESSION_ID },
      { target: { kind: 'environment', environmentId: ENV }, present: vi.fn() }
    )

    expect(outcome).toBe('activated')
    expect(hasStructuredAgentSessionLaunchCancellationTombstone(WT, SESSION_ID)).toBe(false)
  })
})

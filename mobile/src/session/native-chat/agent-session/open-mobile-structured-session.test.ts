import { describe, expect, it, vi } from 'vitest'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { openMobileStructuredSession } from './open-mobile-structured-session'

const NFD_DIR = 'ア\u30d5\u309aリ'
const NFC_DIR = 'ア\u30d7リ'
const NFC_WORKTREE = `repo-1::/v/${NFC_DIR}/task`
const NFD_WORKTREE = `repo-1::/v/${NFD_DIR}/task`
const WIN_FORWARD_WORKTREE = 'repo-win::D:/code/orca'
const WIN_BACKSLASH_WORKTREE = 'repo-win::D:\\code\\orca'
const SESSION_ID = 'sess-claude-1'
const CODEX_SESSION_ID = '686d0557'
const TAB_ID = `structured-agent-session-${SESSION_ID}`
const CODEX_TAB_ID = `structured-agent-session-${CODEX_SESSION_ID}`

function mockClient(sendRequest: ReturnType<typeof vi.fn>): RpcClient {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: openMobileStructuredSession only calls getState, getGeneration, sendRequest, and onStateChange.
  return {
    getState: () => 'connected' as const,
    getGeneration: () => 1,
    sendRequest,
    onStateChange: () => () => {}
  } as unknown as RpcClient
}

describe('openMobileStructuredSession', () => {
  it('reuses loaded inventory across NFD/NFC worktree spellings and canonicalizes activate target', async () => {
    const calls: { method: string; params: unknown }[] = []
    const sendRequest = vi.fn(async (method: string, params: unknown) => {
      calls.push({ method, params })
      if (method === 'orchestration.partyLocation') {
        return {
          ok: true as const,
          result: {
            location: { kind: 'chat', sessionId: SESSION_ID, worktreeId: NFD_WORKTREE }
          }
        }
      }
      if (method === 'session.tabs.activate') {
        return { ok: true as const, result: { worktree: NFC_WORKTREE, tabs: [] } }
      }
      throw new Error(`unexpected RPC method: ${method}`)
    })

    const result = await openMobileStructuredSession({
      client: mockClient(sendRequest),
      source: { kind: 'notification', sessionId: SESSION_ID, worktreeId: NFC_WORKTREE },
      current: () => true,
      inventory: {
        worktreeId: NFC_WORKTREE,
        tabs: [{ id: TAB_ID, sessionId: SESSION_ID, agent: 'claude' }]
      }
    })

    expect(result).toEqual({
      kind: 'opened',
      target: { sessionId: SESSION_ID, worktreeId: NFC_WORKTREE, agent: 'claude' },
      tab: { id: TAB_ID, sessionId: SESSION_ID, agent: 'claude' }
    })
    expect(calls.map((c) => c.method)).toEqual([
      'orchestration.partyLocation',
      'session.tabs.activate'
    ])
    expect(calls[1]?.params).toMatchObject({ worktree: `id:${NFC_WORKTREE}`, tabId: TAB_ID })
  })

  it('prefers canonical forward-slash inventory worktreeId over legacy Windows backslash target on activate', async () => {
    const calls: { method: string; params: unknown }[] = []
    const sendRequest = vi.fn(async (method: string, params: unknown) => {
      calls.push({ method, params })
      if (method === 'orchestration.partyLocation') {
        return {
          ok: true as const,
          result: {
            location: {
              kind: 'chat',
              sessionId: CODEX_SESSION_ID,
              worktreeId: WIN_BACKSLASH_WORKTREE
            }
          }
        }
      }
      if (method === 'session.tabs.activate') {
        return { ok: true as const, result: { worktree: WIN_FORWARD_WORKTREE, tabs: [] } }
      }
      throw new Error(`unexpected RPC method: ${method}`)
    })

    const result = await openMobileStructuredSession({
      client: mockClient(sendRequest),
      source: {
        kind: 'notification',
        sessionId: CODEX_SESSION_ID,
        worktreeId: WIN_BACKSLASH_WORKTREE
      },
      current: () => true,
      inventory: {
        worktreeId: WIN_FORWARD_WORKTREE,
        tabs: [{ id: CODEX_TAB_ID, sessionId: CODEX_SESSION_ID, agent: 'codex' }]
      }
    })

    expect(result).toEqual({
      kind: 'opened',
      target: { sessionId: CODEX_SESSION_ID, worktreeId: WIN_FORWARD_WORKTREE, agent: 'codex' },
      tab: { id: CODEX_TAB_ID, sessionId: CODEX_SESSION_ID, agent: 'codex' }
    })
    expect(calls.map((c) => c.method)).toEqual([
      'orchestration.partyLocation',
      'session.tabs.activate'
    ])
    expect(calls[1]?.params).toMatchObject({
      worktree: `id:${WIN_FORWARD_WORKTREE}`,
      tabId: CODEX_TAB_ID
    })
  })

  it('sends canonical forward-slash worktreeId for refresh, reveal follow-up, and activate when tab is not yet in inventory', async () => {
    const calls: { method: string; params: unknown }[] = []
    let revealed = false
    const sendRequest = vi.fn(async (method: string, params: unknown) => {
      calls.push({ method, params })
      if (method === 'orchestration.partyLocation') {
        return {
          ok: true as const,
          result: {
            location: {
              kind: 'chat',
              sessionId: CODEX_SESSION_ID,
              worktreeId: WIN_BACKSLASH_WORKTREE
            }
          }
        }
      }
      if (method === 'session.tabs.list') {
        return {
          ok: true as const,
          result: {
            worktree: WIN_FORWARD_WORKTREE,
            tabs: revealed
              ? [
                  {
                    type: 'agent-session',
                    id: CODEX_TAB_ID,
                    sessionId: CODEX_SESSION_ID,
                    agent: 'codex'
                  }
                ]
              : []
          }
        }
      }
      if (method === 'agentSession.reveal') {
        revealed = true
        return {
          ok: true as const,
          result: {
            ok: true as const,
            sessionId: CODEX_SESSION_ID,
            workspaceId: WIN_BACKSLASH_WORKTREE,
            agent: 'codex',
            readable: true
          }
        }
      }
      if (method === 'session.tabs.activate') {
        return { ok: true as const, result: { worktree: WIN_FORWARD_WORKTREE, tabs: [] } }
      }
      throw new Error(`unexpected RPC method: ${method}`)
    })

    const result = await openMobileStructuredSession({
      client: mockClient(sendRequest),
      source: {
        kind: 'notification',
        sessionId: CODEX_SESSION_ID,
        worktreeId: WIN_FORWARD_WORKTREE
      },
      current: () => true,
      inventory: {
        worktreeId: WIN_FORWARD_WORKTREE,
        tabs: []
      }
    })

    expect(result).toEqual({
      kind: 'opened',
      target: { sessionId: CODEX_SESSION_ID, worktreeId: WIN_FORWARD_WORKTREE, agent: 'codex' },
      tab: { id: CODEX_TAB_ID, sessionId: CODEX_SESSION_ID, agent: 'codex' }
    })
    const listCalls = calls.filter((c) => c.method === 'session.tabs.list')
    const activateCalls = calls.filter((c) => c.method === 'session.tabs.activate')
    expect(listCalls).toHaveLength(2)
    for (const call of listCalls) {
      expect(call.params).toMatchObject({ worktree: `id:${WIN_FORWARD_WORKTREE}` })
    }
    expect(activateCalls).toHaveLength(1)
    expect(activateCalls[0]?.params).toMatchObject({
      worktree: `id:${WIN_FORWARD_WORKTREE}`,
      tabId: CODEX_TAB_ID
    })
  })
})

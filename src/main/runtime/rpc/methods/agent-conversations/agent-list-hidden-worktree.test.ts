// agent.list keeps agents in worktrees the sidebar hides, since hiding one never stops its agents.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setRuntimeDesktopSurface } from '../../../construction/runtime-desktop-surface'
import { partialRuntimeStore } from '../../../construction/test-context/runtime-store-partial-fixture'
import { MioRuntimeService } from '../../../mio-runtime'
import { RpcDispatcher } from '../../dispatcher'
import { AGENT_CONVERSATION_METHODS } from './agent-conversation-methods'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { AgentListResult } from '../../../../../shared/agent-conversations/agent-conversation-contracts'
import type { AgentStatusIpcPayload } from '../../../../../shared/agent-status/contracts/agent-status-ipc-payload'

function fake<T>(value: unknown): T {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a test fake carries only the fields the code under test reads.
  return value as T
}

type Catalog = {
  repos: Repo[]
  worktrees: object[]
  agentWorktreeIds: string[]
}

const REPO: Repo = {
  id: 'repo-1',
  path: '/home/user/proj',
  displayName: 'proj',
  badgeColor: '',
  kind: 'git',
  addedAt: Date.UTC(2026, 6, 1),
  externalWorktreeVisibilityLegacy: false
}
const MAIN = `${REPO.id}::${REPO.path}`
const NESTED = `${REPO.id}::${REPO.path}/.work/wt/1.2`

const worktree = (id: string, isMainWorktree: boolean, hostId: string | null = 'local') => ({
  id,
  repoId: id.split('::')[0],
  path: id.split('::')[1],
  hostId,
  displayName: id.split('/').at(-1),
  branch: 'refs/heads/b',
  head: 'abc',
  isBare: false,
  isArchived: false,
  isMainWorktree,
  lineage: null,
  parentWorktreeId: null,
  childWorktreeIds: []
})

function agentRow(worktreeId: string, index: number): AgentStatusIpcPayload {
  const session = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
  return fake({
    paneKey: `agent-session:${session}:main`,
    tabId: `agent-session:${session}`,
    worktreeId,
    connectionId: null,
    structuredHost: { kind: 'local' },
    state: 'working',
    agentType: 'pi',
    prompt: 'Reply OK',
    receivedAt: 1,
    stateStartedAt: 1
  })
}

async function listAgents(
  params: { worktreeId?: string },
  catalog: Catalog = {
    repos: [REPO],
    worktrees: [worktree(MAIN, true), worktree(NESTED, false)],
    agentWorktreeIds: [NESTED]
  }
) {
  const { repos } = catalog
  const runtime = new MioRuntimeService(
    partialRuntimeStore({
      getRepos: () => repos,
      getRepo: (id) => repos.find((repo) => repo.id === id),
      getSettings: () => ({
        workspaceDir: '/home/user/mio/workspaces',
        nestWorkspaces: true,
        worktreeVisibilityDefaults: { external: 'hide' }
      }),
      getFolderWorkspaces: () => []
    }),
    undefined,
    {
      getAgentStatusSnapshot: () =>
        catalog.agentWorktreeIds.map((worktreeId, index) => agentRow(worktreeId, index))
    }
  )
  vi.spyOn(
    fake<{ listResolvedWorktreeSnapshot: () => Promise<unknown> }>(runtime),
    'listResolvedWorktreeSnapshot'
  ).mockResolvedValue({
    worktrees: catalog.worktrees,
    platformByRepoId: new Map(repos.map((repo) => [repo.id, 'linux']))
  })
  const dispatcher = new RpcDispatcher({ runtime, methods: AGENT_CONVERSATION_METHODS })
  const response = await dispatcher.dispatch({
    id: '1',
    authToken: 'local',
    method: 'agent.list',
    params
  })
  if (!response.ok) {
    throw new Error(JSON.stringify(response))
  }
  return fake<AgentListResult>(response.result)
}

afterEach(() => {
  setRuntimeDesktopSurface(null)
})

// A `git worktree add` worktree in a repo added after the external-visibility rollout is hidden from
// the sidebar by default; its agents still run and must still be listed.
describe('agent.list in a worktree the sidebar hides', () => {
  it('lists the agent when scoped to that worktree', async () => {
    const result = await listAgents({ worktreeId: NESTED })
    expect(result.agents.map((agent) => agent.worktreeId)).toEqual([NESTED])
    expect(result.hostScope).toEqual({ hostIds: ['local'], omittedHostIds: [] })
  })

  it('still drops worktrees whose owner is ambiguous', async () => {
    // Rows on two hosts with no worktree host leave the owner ambiguous.
    const splitRepo = { ...REPO, id: 'repo-split', path: '/home/user/split' }
    const ambiguousWorktree = `${splitRepo.id}::${splitRepo.path}`
    const result = await listAgents(
      {},
      {
        repos: [REPO, splitRepo, { ...splitRepo, connectionId: 'box' }],
        worktrees: [
          worktree(MAIN, true),
          worktree(NESTED, false),
          worktree(ambiguousWorktree, true, null)
        ],
        agentWorktreeIds: [NESTED, ambiguousWorktree]
      }
    )
    expect(result.agents.map((agent) => agent.worktreeId)).toEqual([NESTED])
  })
})

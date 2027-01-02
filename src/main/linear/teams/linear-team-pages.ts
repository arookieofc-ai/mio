import type {
  LinearLabel,
  LinearMember,
  LinearTeam,
  LinearWorkflowState
} from '../../../shared/linear/workspace-types'
import { buildLinearTeamUrl } from '../../../shared/linear/links'
import type { LinearClientForWorkspace } from '../accounts/linear-account-client'

const TEAM_PAGE_SIZE = 100

type LinearConnectionPage<TNode> = {
  nodes: TNode[]
  pageInfo: { hasNextPage: boolean }
  fetchNext: () => Promise<LinearConnectionPage<TNode>>
}

type TeamLabelNode = LinearLabel & { isGroup: boolean }

type TeamMemberNode = {
  id: string
  displayName: string
  name?: string | null
  email?: string | null
  avatarUrl?: string | null
}

async function allNodes<T>(page: LinearConnectionPage<T>, signal?: AbortSignal): Promise<T[]> {
  // The SDK appends nodes to this connection in place.
  while (page.pageInfo.hasNextPage) {
    signal?.throwIfAborted()
    await page.fetchNext()
  }
  return page.nodes
}

export async function fetchAllTeamsForWorkspace(
  entry: LinearClientForWorkspace,
  signal?: AbortSignal
): Promise<LinearTeam[]> {
  signal?.throwIfAborted()
  const nodes = await allNodes(await entry.client.teams({ first: TEAM_PAGE_SIZE }), signal)
  return nodes.map((t) => ({
    id: t.id,
    workspaceId: entry.workspace.id,
    workspaceName: entry.workspace.organizationName,
    name: t.name,
    key: t.key,
    url:
      buildLinearTeamUrl({
        organizationUrlKey: entry.workspace.organizationUrlKey,
        teamKey: t.key
      }) ?? undefined
  }))
}

export async function fetchAllTeamStates(
  team: {
    states: (variables?: { first?: number }) => Promise<LinearConnectionPage<LinearWorkflowState>>
  },
  signal?: AbortSignal
): Promise<LinearWorkflowState[]> {
  const nodes = await allNodes(await team.states({ first: TEAM_PAGE_SIZE }), signal)
  return nodes
    .map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      color: s.color,
      position: s.position
    }))
    .sort((a, b) => a.position - b.position)
}

export async function fetchAllTeamLabels(
  team: {
    labels: (variables?: { first?: number }) => Promise<LinearConnectionPage<TeamLabelNode>>
  },
  signal?: AbortSignal
): Promise<LinearLabel[]> {
  const nodes = await allNodes(await team.labels({ first: TEAM_PAGE_SIZE }), signal)
  return nodes.filter((l) => !l.isGroup).map((l) => ({ id: l.id, name: l.name, color: l.color }))
}

export async function fetchAllTeamMembers(
  team: {
    members: (variables?: { first?: number }) => Promise<LinearConnectionPage<TeamMemberNode>>
  },
  signal?: AbortSignal
): Promise<LinearMember[]> {
  const nodes = await allNodes(await team.members({ first: TEAM_PAGE_SIZE }), signal)
  return nodes.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    name: m.name ?? undefined,
    email: m.email ?? undefined,
    avatarUrl: m.avatarUrl ?? undefined
  }))
}

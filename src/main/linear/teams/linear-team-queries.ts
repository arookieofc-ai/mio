import type { Team } from '@linear/sdk'
import { errorMessage } from '../../../shared/errors/error-message'
import type {
  LinearTeam,
  LinearWorkspaceError,
  LinearWorkspaceSelection
} from '../../../shared/linear/workspace-types'
import { acquire, release } from '../requests/linear-request-concurrency'
import { clearToken } from '../accounts/linear-token-store'
import { getClients, isAuthError } from '../accounts/linear-account-client'
import {
  fetchAllTeamLabels,
  fetchAllTeamMembers,
  fetchAllTeamsForWorkspace,
  fetchAllTeamStates
} from './linear-team-pages'

async function readWorkspaceTeams(
  workspaceId: LinearWorkspaceSelection | null | undefined,
  mode: 'default' | 'strict' | 'agent',
  signal?: AbortSignal
): Promise<{ teams: LinearTeam[]; errors: LinearWorkspaceError[] }> {
  const entries = await getClients(workspaceId, signal)
  if (entries.length === 0) {
    return { teams: [], errors: [] }
  }

  const results = await Promise.all(
    entries.map(async (entry) => {
      await acquire(signal)
      try {
        return { teams: await fetchAllTeamsForWorkspace(entry, signal), error: null }
      } catch (error) {
        const auth = isAuthError(error)
        if (auth) {
          await clearToken(entry.workspace.id)
        }
        if (mode === 'strict' || (mode === 'default' && auth && workspaceId !== 'all')) {
          throw error
        }
        if (mode === 'default') {
          if (!auth) {
            console.warn('[linear] listTeams failed:', error)
          }
          return { teams: [], error: null }
        }
        return {
          teams: [],
          error: {
            workspaceId: entry.workspace.id,
            workspaceName: entry.workspace.organizationName,
            type: auth ? 'auth' : 'unknown',
            message: errorMessage(error)
          } satisfies LinearWorkspaceError
        }
      } finally {
        release()
      }
    })
  )
  return {
    teams: results.flatMap((result) => result.teams).sort((a, b) => a.name.localeCompare(b.name)),
    errors: results.flatMap((result) => (result.error ? [result.error] : []))
  }
}

export async function listTeams(
  workspaceId?: LinearWorkspaceSelection | null
): Promise<LinearTeam[]> {
  return (await readWorkspaceTeams(workspaceId, 'default')).teams
}

export async function listTeamsOrThrow(
  workspaceId?: LinearWorkspaceSelection | null,
  signal?: AbortSignal
): Promise<LinearTeam[]> {
  return (await readWorkspaceTeams(workspaceId, 'strict', signal)).teams
}

export async function listTeamsForAgent(
  workspaceId?: LinearWorkspaceSelection | null
): Promise<{ teams: LinearTeam[]; errors: LinearWorkspaceError[] }> {
  return readWorkspaceTeams(workspaceId, 'agent')
}

async function readTeamResource<T>(
  teamId: string,
  workspaceId: string | null | undefined,
  fetchAll: (team: Team, signal?: AbortSignal) => Promise<T[]>,
  fallbackWarning?: string,
  signal?: AbortSignal
): Promise<T[]> {
  const entry = (await getClients(workspaceId, signal))[0]
  if (!entry) {
    return []
  }

  await acquire(signal)
  try {
    signal?.throwIfAborted()
    const team = await entry.client.team(teamId)
    signal?.throwIfAborted()
    return await fetchAll(team, signal)
  } catch (error) {
    if (isAuthError(error)) {
      await clearToken(entry.workspace.id)
      throw error
    }
    if (!fallbackWarning) {
      throw error
    }
    console.warn(`[linear] ${fallbackWarning} failed:`, error)
    return []
  } finally {
    release()
  }
}

function teamResource<T>(
  fetchAll: (team: Team, signal?: AbortSignal) => Promise<T[]>,
  warning: string
) {
  return {
    async read(teamId: string, workspaceId?: string | null): Promise<T[]> {
      return readTeamResource(teamId, workspaceId, fetchAll, warning)
    },
    async readOrThrow(
      teamId: string,
      workspaceId?: string | null,
      signal?: AbortSignal
    ): Promise<T[]> {
      return readTeamResource(teamId, workspaceId, fetchAll, undefined, signal)
    }
  }
}

export const { read: getTeamStates, readOrThrow: getTeamStatesOrThrow } = teamResource(
  fetchAllTeamStates,
  'getTeamStates'
)
export const { read: getTeamLabels, readOrThrow: getTeamLabelsOrThrow } = teamResource(
  fetchAllTeamLabels,
  'getTeamLabels'
)
export const { read: getTeamMembers, readOrThrow: getTeamMembersOrThrow } = teamResource(
  fetchAllTeamMembers,
  'getTeamMembers'
)

export async function getViewerForWorkspaceOrThrow(
  workspaceId: string,
  signal?: AbortSignal
): Promise<{ id: string; displayName?: string | null; avatarUrl?: string | null }> {
  const entry = (await getClients(workspaceId, signal))[0]
  if (!entry) {
    throw new Error('Not connected to Linear')
  }

  await acquire(signal)
  try {
    signal?.throwIfAborted()
    const viewer = await entry.client.viewer
    return {
      id: viewer.id,
      displayName: viewer.displayName,
      avatarUrl: viewer.avatarUrl ?? undefined
    }
  } catch (error) {
    if (isAuthError(error)) {
      await clearToken(entry.workspace.id)
    }
    throw error
  } finally {
    release()
  }
}

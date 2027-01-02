import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'

export type RepoOrderMutationOperations = {
  state: PersistedState
  syncProjectHostSetupCompatibilityState: () => void
  scheduleSave: () => void
}

// A missing or repeated id invalidates the entire order, including after concurrent catalog changes.
function orderRepos(repos: Repo[], orderedIds: string[]): Repo[] | null {
  if (orderedIds.length !== repos.length) {
    return null
  }
  const remaining = new Map(repos.map((repo) => [repo.id, repo]))
  if (remaining.size !== repos.length) {
    return null
  }
  const ordered: Repo[] = []
  for (const id of orderedIds) {
    const repo = typeof id === 'string' ? remaining.get(id) : undefined
    if (!repo) {
      return null
    }
    remaining.delete(id)
    ordered.push(repo)
  }
  return ordered
}

export class RepoOrderPersistenceOperations {
  constructor(private readonly operations: RepoOrderMutationOperations) {}

  private saveCatalog(): void {
    this.operations.syncProjectHostSetupCompatibilityState()
    this.operations.scheduleSave()
  }

  addRepo(repo: Repo): void {
    this.operations.state.repos.push(repo)
    this.saveCatalog()
  }

  reorderRepos(orderedIds: string[]): boolean {
    const next = orderRepos(this.operations.state.repos, orderedIds)
    if (!next) {
      return false
    }
    this.operations.state.repos = next
    this.saveCatalog()
    return true
  }

  // Same repo IDs can repeat across hosts, so drag order is host-scoped.
  reorderReposForHost(orderedIds: string[], hostId: ExecutionHostId): boolean {
    const current = this.operations.state.repos
    const hostRepos = current.filter((repo) => getRepoExecutionHostId(repo) === hostId)
    const reorderedHostRepos = orderRepos(hostRepos, orderedIds)
    if (!reorderedHostRepos) {
      return false
    }
    let nextHostIndex = 0
    this.operations.state.repos = current.map((repo) =>
      getRepoExecutionHostId(repo) === hostId ? reorderedHostRepos[nextHostIndex++] : repo
    )
    this.saveCatalog()
    return true
  }
}

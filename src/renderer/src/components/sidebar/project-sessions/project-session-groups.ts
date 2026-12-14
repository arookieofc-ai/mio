import type {
  ActivityThreadGroup,
  AgentPaneThread
} from '@/components/activity/threads/activity-thread-types'
import { getActivityThreadExecutionHostId } from '@/components/activity/thread-list/activity-thread-actions'
import type { AgentPaneThreadsStoreData } from '@/components/activity/threads/use-agent-pane-thread-store-data'
import { getRepoRowIdentity } from '@/store/repos/repo-host-identity'
import { isExecutionHostAliasForWorktree } from '@/lib/workspace/ownership/worktree-execution-host-alias'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { BotHomeOwner } from '../../../../../shared/bots/bot-homes'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import { getFolderWorkspaceHostId } from '../../../../../shared/folder-workspaces/folder-workspace-host-id'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { composeWorktreeHostIdentity } from '../../../../../shared/worktree/host-qualified-identity'
import { resolveAncestorGroupKey } from './project-session-tree'

export type ProjectSessionTarget =
  | { kind: 'repo'; repo: Repo }
  | { kind: 'folder'; workspaceId: string; hostId: ExecutionHostId }

export type ProjectSessionGroup = ActivityThreadGroup & {
  path: string
  target?: ProjectSessionTarget
}

export function buildProjectSessionGroups(
  data: Pick<
    AgentPaneThreadsStoreData,
    'repos' | 'projectGroups' | 'folderWorkspaces' | 'defaultHostId'
  >,
  threads: readonly AgentPaneThread[],
  query: string,
  botHomeOwners: readonly BotHomeOwner[],
  proxyRuntimeHostId?: ExecutionHostId,
  parentPaneKeyByChild?: ReadonlyMap<string, string>
): ProjectSessionGroup[] {
  const groups = new Map<string, ProjectSessionGroup>()
  for (const repo of data.repos) {
    if (isRepoHidden(repo)) {
      continue
    }
    const key = getRepoRowIdentity(repo)
    groups.set(key, {
      key,
      label: repo.displayName,
      path: repo.path,
      target: { kind: 'repo', repo },
      threads: []
    })
  }

  const catalogHost = (hostId: ExecutionHostId) =>
    hostId === LOCAL_EXECUTION_HOST_ID ? (proxyRuntimeHostId ?? hostId) : hostId
  const botHomes = new Set(
    botHomeOwners.map((owner) =>
      composeWorktreeHostIdentity(
        catalogHost(owner.hostId),
        folderWorkspaceKey(owner.folderWorkspaceId)
      )
    )
  )
  const folderGroupKeys = new Map<string, string>()
  const groupsByHost = new Map(
    (data.projectGroups ?? []).map((group) => [
      composeWorktreeHostIdentity(catalogHost(getRepoExecutionHostId(group)), group.id),
      group
    ])
  )
  for (const folder of selectFolderWorkspaces(data)) {
    const hostId = getFolderWorkspaceHostId(folder, data.projectGroups ?? [])
    const workspaceId = folderWorkspaceKey(folder.id)
    const projectGroup = groupsByHost.get(
      composeWorktreeHostIdentity(catalogHost(hostId), folder.projectGroupId)
    )
    const identity = composeWorktreeHostIdentity(catalogHost(hostId), workspaceId)
    // Managed folder groups are omitted from the project catalog but their sessions still exist.
    if (!projectGroup || botHomes.has(identity)) {
      continue
    }
    const key = JSON.stringify([
      'folder',
      catalogHost(hostId),
      folder.projectGroupId,
      normalizeRuntimePathForComparison(folder.folderPath)
    ])
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        label: projectGroup.name,
        path: folder.folderPath,
        threads: []
      })
    }
    const group = groups.get(key)!
    if (!group.target && !folder.isArchived) {
      group.target = { kind: 'folder', workspaceId, hostId }
    }
    folderGroupKeys.set(identity, key)
  }

  const ownGroupKeyByPaneKey = new Map<string, string>()
  const botHomePaneKeys = new Set<string>()
  for (const thread of threads) {
    const hostId = getActivityThreadExecutionHostId(thread, data.defaultHostId)
    const threadIdentity = composeWorktreeHostIdentity(catalogHost(hostId), thread.worktree.id)
    if (botHomes.has(threadIdentity)) {
      botHomePaneKeys.add(thread.paneKey)
      continue
    }
    const folderGroup = folderGroupKeys.get(threadIdentity)
    if (!folderGroup && thread.worktree.id.startsWith('folder:')) {
      continue
    }
    const repo = thread.repo
    const key =
      folderGroup ??
      (repo &&
      (getRepoExecutionHostId(repo) === hostId ||
        (thread.worktree.runtimeOwnerEnvironmentId &&
          isExecutionHostAliasForWorktree(getRepoExecutionHostId(repo), thread.worktree)))
        ? getRepoRowIdentity(repo)
        : null)
    if (key && groups.has(key) && !ownGroupKeyByPaneKey.has(thread.paneKey)) {
      ownGroupKeyByPaneKey.set(thread.paneKey, key)
    }
  }

  for (const thread of threads) {
    if (botHomePaneKeys.has(thread.paneKey)) {
      continue
    }
    const key = resolveAncestorGroupKey(thread.paneKey, ownGroupKeyByPaneKey, parentPaneKeyByChild)
    if (key) {
      groups.get(key)?.threads.push(thread)
    }
  }

  const search = query.trim().toLowerCase()
  return [...groups.values()].filter(
    ({ label, path, threads: sessions, target }) =>
      sessions.length > 0 ||
      (target && (label.toLowerCase().includes(search) || path.toLowerCase().includes(search)))
  )
}

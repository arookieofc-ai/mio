import type { StructuredAgentLaunchSources } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getRepoDialableSshTargetId,
  getRepoExecutionHostId,
  getSshTargetIdForExecutionHost,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { getRepoMainWorktreeId, splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import type { Repo } from '../../../shared/repository/repo-types'
import { getProfileUserDataPath } from '../../mio-profiles/profile-storage-paths'
import { isDirectSshTarget } from './direct-ssh-workspace'
import { resolveDirectSshAgent } from './direct-ssh-agent'

export function directChatTarget(host: ExecutionHostId) {
  const id = getSshTargetIdForExecutionHost(host)
  return id && isDirectSshTarget(id) ? id : null
}

export function directChatWorkspace(repos: readonly Repo[], workspaceId: string) {
  const parsed = splitWorktreeIdForFilesystem(workspaceId)
  if (!parsed) {
    return null
  }
  const rows = repos.filter((row) => row.id === parsed.repoId)
  const directRows = rows.filter((row) => row.directSsh)
  if (directRows.length === 0) {
    return null
  }
  const matchingRows = directRows.filter((row) => workspaceId === getRepoMainWorktreeId(row))
  if (matchingRows.length !== 1) {
    throw new Error('SSH project is unavailable')
  }

  const repo = matchingRows[0]!
  const id = getRepoDialableSshTargetId(repo)
  if (!id || !isDirectSshTarget(id)) {
    throw new Error('SSH project is unavailable')
  }
  return { id, root: repo.path }
}

export function repoChatTarget(repo: Repo) {
  return {
    executionHostId: getRepoExecutionHostId(repo),
    worktree: { id: getRepoMainWorktreeId(repo), path: repo.path }
  }
}

export async function chatWorkingDirectory(target: {
  executionHostId: ExecutionHostId
  worktree: { id: string; path: string }
}) {
  const id = directChatTarget(target.executionHostId)
  if (!id) {
    if (getSshTargetIdForExecutionHost(target.executionHostId)) {
      throw new Error('SSH project is unavailable')
    }
    return target.worktree.path
  }
  const hash = createHash('sha256')
    .update(JSON.stringify([id, target.worktree.id]))
    .digest('hex')
  const cwd = join(getProfileUserDataPath(), 'ssh-chat', hash)
  await mkdir(cwd, { recursive: true, mode: 0o700 })
  return cwd
}

export function directChatLaunch(
  sources: StructuredAgentLaunchSources,
  record: AgentSessionRecord
) {
  const workspace = () => sources.directWorkspace?.(record.location.workspaceId)
  const direct = workspace()
  const ownsWorkspace = () => {
    const current = sources.store.requireWritableRecord(record.sessionId)
    const target = workspace()
    return (
      !!direct &&
      current.lease.claimStatus === 'live' &&
      current.lease.runtimeFence === record.lease.runtimeFence &&
      target?.id === direct.id &&
      target.root === direct.root
    )
  }
  const remoteAgent = resolveDirectSshAgent(record, direct ?? null, ownsWorkspace)
  if (!direct) {
    return null
  }
  if ((record.provider !== 'claude' && record.provider !== 'codex') || record.launchDirectory) {
    throw new Error('Use a new Codex or Claude chat for this SSH project.')
  }
  return {
    remoteAgent,
    instructions: [
      'The project is on the SSH host. Use mio_ssh for project files, AGENTS.md, Git, builds and tests.',
      'Built-in tools including Bash run on the user’s local computer in a separate launch folder. Use them for local tasks. Never substitute local execution for a failed SSH operation.',
      'After reconnecting to the same host, retry in this chat. Check the outcome of interrupted writes and commands before repeating them.'
    ].join(' '),
    async tools(localTools: SessionMcpTools) {
      const { directChatTools } = await import('./direct-ssh-tools')
      return directChatTools(record.provider, direct, localTools, ownsWorkspace)
    }
  }
}

import { describe, expect, it } from 'vitest'
import type { WorkspacePortProbe } from '../../shared/workspace/ports/workspace-ports'
import {
  attributePortsToWorkspaces,
  normalizeWorkspacePortProbes
} from './local-workspace-port-attribution'

function workspace(id: string, path: string): WorkspacePortProbe {
  return { id, repoId: 'repo', displayName: id, path }
}

function attributedOwner(
  probe: { cwd?: string; commandLine?: string },
  worktrees: WorkspacePortProbe[]
) {
  return attributePortsToWorkspaces(
    [{ host: '127.0.0.1', port: 3000, ...probe }],
    normalizeWorkspacePortProbes(worktrees)
  )[0].owner
}

describe('cwd attribution with a filesystem-root workspace', () => {
  const root = workspace('root', '/')

  it('attributes a cwd below the root to the root', () => {
    expect(attributedOwner({ cwd: '/tmp/project' }, [root])).toMatchObject({
      worktreeId: 'root',
      confidence: 'cwd'
    })
    expect(attributedOwner({ cwd: '/' }, [root])?.worktreeId).toBe('root')
  })

  it('prefers a deeper workspace and rejects sibling prefixes', () => {
    const worktrees = [root, workspace('project', '/tmp/project')]
    expect(attributedOwner({ cwd: '/tmp/project/src' }, worktrees)?.worktreeId).toBe('project')
    expect(attributedOwner({ cwd: '/tmp/project2' }, worktrees)?.worktreeId).toBe('root')
    expect(attributedOwner({ cwd: '/ab' }, [workspace('a', '/a')])).toBeUndefined()
  })

  it('does not claim ports by command line alone', () => {
    // A root would otherwise own every process whose command line contains an absolute path.
    expect(attributedOwner({ commandLine: 'node /tmp/project/server.js' }, [root])).toBeUndefined()
  })
})

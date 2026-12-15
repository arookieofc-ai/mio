import { afterEach, describe, expect, it } from 'vitest'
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

describe('path separators', () => {
  const realPlatform = process.platform
  const setPlatform = (platform: NodeJS.Platform): void => {
    Object.defineProperty(process, 'platform', { value: platform })
  }
  afterEach(() => setPlatform(realPlatform))

  it('keeps a literal backslash in a POSIX workspace path distinct from a slash path', () => {
    setPlatform('linux')
    const workspaces = [
      workspace('literal', '/tmp/proj\\ect'),
      workspace('nested', '/tmp/proj/ect')
    ]
    expect(attributedOwner({ cwd: '/tmp/proj\\ect/src' }, workspaces)?.worktreeId).toBe('literal')
    expect(attributedOwner({ cwd: '/tmp/proj/ect/src' }, workspaces)?.worktreeId).toBe('nested')
    expect(
      attributedOwner({ commandLine: 'node /tmp/proj/ect/server.js' }, [workspaces[0]])
    ).toBeUndefined()
  })

  it('still folds separators and case on Windows', () => {
    setPlatform('win32')
    const workspaces = [workspace('repo', '/Repo/App')]
    expect(attributedOwner({ cwd: '/repo\\app\\src' }, workspaces)?.worktreeId).toBe('repo')
    expect(
      attributedOwner({ commandLine: 'node \\REPO\\app\\server.js' }, workspaces)
    ).toMatchObject({ worktreeId: 'repo', confidence: 'command' })
  })
})

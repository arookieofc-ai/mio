import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../construction/test-context/runtime-store-partial-fixture'
import type { ResolvedRuntimeFileTarget, ResolvedRuntimeFileWorktree } from './file-target'
import { graphRevisionChanges } from './knowledge-graph-freshness'

const gitExecFileAsync = vi.hoisted(() => vi.fn())
vi.mock('../../git/command-runner/git-exec-file', () => ({ gitExecFileAsync }))
vi.mock('../../ssh/direct/direct-ssh-workspace', () => ({ directGit: vi.fn() }))

let base: string
let root: string

beforeEach(async () => {
  invalidateAuthorizedRootsCache()
  base = await realpath(await mkdtemp(join(tmpdir(), 'mio-knowledge-graph-freshness-')))
  root = join(base, 'project')
  await mkdir(root)
  installFakeAppEnvironment({ getPath: (name) => join(base, name) })
  gitExecFileAsync.mockReset()
})

afterEach(async () => {
  invalidateAuthorizedRootsCache()
  await rm(base, { recursive: true, force: true })
})

function host(
  target: Pick<ResolvedRuntimeFileTarget, 'wslDistro' | 'localGitOptions' | 'isFolderWorkspace'>
) {
  const store = partialRuntimeStore({
    getProfileStorageDirectory: () => join(base, 'profile'),
    getFolderWorkspaces: () => [
      storeFolderWorkspace({ id: 'project', projectGroupId: 'projects', folderPath: root })
    ]
  })
  const resolvedTarget: ResolvedRuntimeFileTarget = {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the freshness route only needs the target identity and path.
    worktree: { id: 'project', path: root } as ResolvedRuntimeFileWorktree,
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    ...target
  }
  return {
    requireStore: () => store,
    resolveRuntimeFileTarget: async () => resolvedTarget
  }
}

it('passes explicit WSL Git options to graph freshness for a drive-backed project', async () => {
  gitExecFileAsync.mockResolvedValueOnce({ stdout: 'src/index.ts\0' }).mockResolvedValueOnce({
    stdout: '1 2\n'
  })
  const result = await graphRevisionChanges(
    host({ wslDistro: 'Ubuntu', localGitOptions: { wslDistro: 'Ubuntu' } }),
    {
      worktree: 'id:project',
      head: 'a'.repeat(40),
      commit: 'b'.repeat(7)
    }
  )
  expect(result).toMatchObject({ ahead: 1, behind: 2, count: 1, paths: ['src/index.ts'] })
  expect(gitExecFileAsync).toHaveBeenNthCalledWith(
    1,
    expect.arrayContaining(['diff', 'b'.repeat(7), 'a'.repeat(40)]),
    expect.objectContaining({ cwd: root, wslDistro: 'Ubuntu' })
  )
  expect(gitExecFileAsync).toHaveBeenNthCalledWith(
    2,
    expect.arrayContaining(['rev-list', `${'b'.repeat(7)}...${'a'.repeat(40)}`]),
    expect.objectContaining({ cwd: root, wslDistro: 'Ubuntu' })
  )
})

it('skips Git freshness checks for a Folder Workspace on the local server', async () => {
  await expect(
    graphRevisionChanges(host({ isFolderWorkspace: true }), {
      worktree: 'id:project',
      head: 'a'.repeat(40),
      commit: 'b'.repeat(7)
    })
  ).resolves.toEqual({ ahead: 0, behind: 0, count: 0, paths: [] })
  expect(gitExecFileAsync).not.toHaveBeenCalled()
})

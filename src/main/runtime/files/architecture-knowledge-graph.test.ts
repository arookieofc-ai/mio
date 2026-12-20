import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../construction/test-context/runtime-store-partial-fixture'
import type { ResolvedRuntimeFileWorktree } from './file-target'
import { compareGraphBaseline } from './knowledge-graph-baseline'
import {
  queryKnowledgeGraph,
  resolveGraphGenerationDirectory,
  resolveGraphGenerationTarget,
  type GraphHost
} from './architecture-knowledge-graph'

let base: string
let root: string
let other: string
let host: GraphHost
const worktree = 'id:project'

beforeEach(async () => {
  invalidateAuthorizedRootsCache()
  base = await realpath(await mkdtemp(join(tmpdir(), 'mio-knowledge-graph-')))
  root = join(base, 'project')
  other = join(base, 'other')
  await mkdir(root)
  await mkdir(other)
  installFakeAppEnvironment({ getPath: (name) => join(base, name) })
  const store = partialRuntimeStore({
    getProfileStorageDirectory: () => join(base, 'profile'),
    getFolderWorkspaces: () => [
      storeFolderWorkspace({ id: 'project', projectGroupId: 'projects', folderPath: root }),
      storeFolderWorkspace({ id: 'other', projectGroupId: 'projects', folderPath: other })
    ]
  })
  host = {
    requireStore: () => store,
    resolveRuntimeFileTarget: async () => ({
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: graph reads only use the resolved worktree path.
      worktree: { id: 'project', path: root } as ResolvedRuntimeFileWorktree,
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
  }
})

afterEach(async () => {
  invalidateAuthorizedRootsCache()
  await rm(base, { recursive: true, force: true })
})

function graph(name: string) {
  return JSON.stringify({
    version: '1.0.0',
    project: { name },
    nodes: [{ id: 'file:index.ts', name: 'index.ts', type: 'file', filePath: 'index.ts' }],
    edges: []
  })
}

it('reloads a replaced graph under the selected subdirectory and rechecks containment before cache hits', async () => {
  const scanRoot = join(root, 'app')
  const directory = join(scanRoot, '.ua')
  const file = join(directory, 'knowledge-graph.json')
  await mkdir(directory, { recursive: true })
  const params = { worktree, scanRoot, query: 'index.ts' }
  await expect(queryKnowledgeGraph(host, params)).resolves.toMatchObject({ status: 'missing' })
  await writeFile(file, graph('alpha'))
  await expect(queryKnowledgeGraph(host, params)).resolves.toMatchObject({
    status: 'ready',
    info: { project: { name: 'alpha' } },
    total: 1
  })
  await writeFile(join(directory, 'replacement'), graph('bravo'))
  await rename(join(directory, 'replacement'), file)
  await expect(queryKnowledgeGraph(host, params)).resolves.toMatchObject({
    status: 'ready',
    info: { project: { name: 'bravo' } }
  })
  const sibling = join(root, 'sibling')
  await rename(directory, sibling)
  await symlink(sibling, directory, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(queryKnowledgeGraph(host, params)).rejects.toThrow('outside scan root')
})

it('rejects a scan directory linked to another authorized workspace for both reading and generation', async () => {
  const scanRoot = join(root, 'app')
  await symlink(other, scanRoot, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(queryKnowledgeGraph(host, { worktree, scanRoot })).rejects.toThrow(
    'outside workspace'
  )
  await expect(resolveGraphGenerationDirectory(host, { worktree, scanRoot })).rejects.toThrow(
    'outside workspace'
  )
})

it('preserves the resolved runtime metadata for graph generation', async () => {
  host.resolveRuntimeFileTarget = async () => ({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: graph generation only needs the resolved path.
    worktree: { id: 'project', path: root } as ResolvedRuntimeFileWorktree,
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    wslDistro: 'Ubuntu-22.04',
    localGitOptions: { wslDistro: 'Ubuntu-22.04' }
  })

  await expect(resolveGraphGenerationTarget(host, { worktree })).resolves.toMatchObject({
    directory: root,
    wslDistro: 'Ubuntu-22.04',
    localGitOptions: { wslDistro: 'Ubuntu-22.04' }
  })
})

it('keeps a validated baseline per scan directory and rejects a save after the graph changes', async () => {
  const scanRoot = join(root, 'app')
  const file = join(scanRoot, '.ua', 'knowledge-graph.json')
  await mkdir(join(scanRoot, '.ua'), { recursive: true })
  await writeFile(file, graph('first'))
  const first = await queryKnowledgeGraph(host, { worktree, scanRoot })
  if (first.status !== 'ready' || !first.digest) {
    throw new Error('Missing first graph')
  }
  const save = { worktree, scanRoot, digest: first.digest, save: true }
  await compareGraphBaseline(host, save)
  await writeFile(file, graph('next').replaceAll('index.ts', 'renamed.ts'))
  await expect(compareGraphBaseline(host, save)).rejects.toThrow('Knowledge graph changed')
  const next = await queryKnowledgeGraph(host, { worktree, scanRoot })
  if (next.status !== 'ready' || !next.digest) {
    throw new Error('Missing replacement graph')
  }
  await expect(
    compareGraphBaseline(host, { worktree, scanRoot, digest: next.digest })
  ).resolves.toMatchObject({
    nodes: { added: 1, removed: 1, modified: 0 }
  })
  await mkdir(join(root, '.ua'))
  await writeFile(join(root, '.ua', 'knowledge-graph.json'), graph('first'))
  await expect(compareGraphBaseline(host, { worktree, digest: first.digest })).resolves.toBeNull()
})

it('does not publish a stale baseline when the graph changes before publication', async () => {
  const scanRoot = join(root, 'app')
  const file = join(scanRoot, '.ua', 'knowledge-graph.json')
  await mkdir(join(scanRoot, '.ua'), { recursive: true })
  await writeFile(file, graph('baseline'))
  const baseline = await queryKnowledgeGraph(host, { worktree, scanRoot })
  if (baseline.status !== 'ready' || !baseline.digest) {
    throw new Error('Missing baseline graph')
  }
  await compareGraphBaseline(host, {
    worktree,
    scanRoot,
    digest: baseline.digest,
    save: true
  })

  await writeFile(file, graph('current').replaceAll('index.ts', 'current.ts'))
  const current = await queryKnowledgeGraph(host, { worktree, scanRoot })
  if (current.status !== 'ready' || !current.digest) {
    throw new Error('Missing current graph')
  }
  const resolveTarget = host.resolveRuntimeFileTarget
  let targetReads = 0
  host.resolveRuntimeFileTarget = async (worktreeId) => {
    targetReads++
    if (targetReads === 2) {
      await writeFile(file, graph('newer').replaceAll('index.ts', 'newer.ts'))
    }
    return resolveTarget(worktreeId)
  }

  await expect(
    compareGraphBaseline(host, {
      worktree,
      scanRoot,
      digest: current.digest,
      save: true
    })
  ).rejects.toThrow('Knowledge graph changed')

  await writeFile(file, graph('current').replaceAll('index.ts', 'current.ts'))
  await expect(
    compareGraphBaseline(host, { worktree, scanRoot, digest: current.digest })
  ).resolves.toMatchObject({ baseline: { digest: baseline.digest } })
})

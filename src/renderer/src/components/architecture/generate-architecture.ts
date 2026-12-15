import {
  projectGraphSchema,
  architectureEvidencePaths
} from '../../../../shared/architecture/project-graph'
import { groupSourceFiles } from '../../../../shared/architecture/directory-modules'
import {
  changedImportTargets,
  importSearches,
  findImportDependencies
} from '../../../../shared/architecture/import-dependencies'
import { mapWithConcurrency } from '../../../../shared/concurrency/map-with-concurrency'
import { createModuleIndex, type ChangedFile } from '../../../../shared/architecture/change-impact'
import {
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import {
  listRuntimeFiles,
  searchRuntimeFiles
} from '@/runtime/files/search/runtime-file-search-client'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { statRuntimePath } from '@/runtime/files/metadata/runtime-file-metadata-client'
import { readRuntimeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import type { ArchitectureWorkspace, GraphProvider } from './architecture-snapshot'

const FILE_LIMIT = 50_000
const PROJECT_FILE = '.mio/architecture.json'
const PROJECT_FILE_LIMIT = 4 * 1024 * 1024
export class ProjectGraphFileError extends Error {}

function ensureCurrent(workspace: ArchitectureWorkspace, signal: AbortSignal) {
  signal.throwIfAborted()
  const { target, pairingRevision } = workspace
  if (
    target.kind === 'environment' &&
    (pairingRevision === undefined ||
      getRuntimeEnvironmentRevision(target.environmentId) !== pairingRevision)
  ) {
    throw new Error('Workspace host changed')
  }
}

async function readProjectGraph(workspace: ArchitectureWorkspace, signal: AbortSignal) {
  const context = { ...workspace, expectedEnvironmentPairingRevision: workspace.pairingRevision }
  const filePath = resolveRuntimePath(workspace.worktreePath, PROJECT_FILE)
  try {
    const metadata = await statRuntimePath(context, filePath)
    if (metadata.isDirectory || metadata.size > PROJECT_FILE_LIMIT) {
      throw new Error('Invalid project file size')
    }
    ensureCurrent(workspace, signal)
    const file = await readRuntimeFileContent({ ...context, filePath, relativePath: PROJECT_FILE })
    if (file.isBinary || file.content.length > PROJECT_FILE_LIMIT) {
      throw new Error('Invalid project file')
    }
    const graph = projectGraphSchema.parse(JSON.parse(file.content))
    createModuleIndex(graph, workspace.worktreePath)
    const paths = architectureEvidencePaths(graph)
    await mapWithConcurrency([...paths], 4, async (path) => {
      ensureCurrent(workspace, signal)
      const stat = await statRuntimePath(context, resolveRuntimePath(workspace.worktreePath, path))
      if (stat.isDirectory) {
        throw new Error('Expected source file')
      }
    })
    ensureCurrent(workspace, signal)
    return { graph, truncated: false, provider: 'project' as const }
  } catch {
    throw new ProjectGraphFileError('Invalid project architecture file')
  }
}

async function scanWorkspace(
  workspace: ArchitectureWorkspace,
  signal: AbortSignal,
  preferProject: boolean,
  changes: readonly ChangedFile[]
) {
  const rootPath = workspace.worktreePath
  const context = { ...workspace, expectedEnvironmentPairingRevision: workspace.pairingRevision }
  const listing = await listRuntimeFiles(context, {
    rootPath,
    includeIgnored: false,
    maxResults: FILE_LIMIT,
    signal
  })
  ensureCurrent(workspace, signal)
  const paths = listing.flatMap(
    (file) => relativePathInsideRoot(rootPath, resolveRuntimePath(rootPath, file)) || []
  )
  if (preferProject && paths.includes(PROJECT_FILE)) {
    return readProjectGraph(workspace, signal)
  }
  const { modules, truncated } = groupSourceFiles(paths)
  if (!modules.length) {
    return null
  }
  const targets = changedImportTargets(rootPath, paths, changes)
  const results = await mapWithConcurrency(
    importSearches(rootPath, modules, paths, targets),
    2,
    (options) => {
      ensureCurrent(workspace, signal)
      return searchRuntimeFiles(context, options, signal).catch(() => {
        ensureCurrent(workspace, signal)
        return { truncated: true, files: [] }
      })
    }
  )
  ensureCurrent(workspace, signal)
  const imports = findImportDependencies(
    rootPath,
    paths,
    modules,
    results.flatMap((result) => result.files),
    targets
  )
  const graph = projectGraphSchema.parse({
    version: 1,
    modules,
    dependencies: imports.dependencies,
    references: imports.references
  })
  createModuleIndex(graph, rootPath)
  return {
    graph,
    provider: 'scan' as const,
    truncated:
      listing.length >= FILE_LIMIT ||
      truncated ||
      results.some((result) => result.truncated) ||
      imports.truncated
  }
}

export async function generateArchitecture(
  workspace: ArchitectureWorkspace,
  provider: GraphProvider,
  language: 'en' | 'zh',
  signal: AbortSignal,
  changes: readonly ChangedFile[],
  preferProject = false
) {
  ensureCurrent(workspace, signal)
  if (provider === 'project') {
    return readProjectGraph(workspace, signal)
  }
  if (provider === 'scan') {
    return scanWorkspace(workspace, signal, preferProject, changes)
  }
  const response = await callRuntimeRpc<unknown>(
    workspace.target,
    'project.architecture.analyze',
    {
      worktree: toRuntimeWorktreeSelector(workspace.worktreeId),
      agent: provider,
      language
    },
    { timeoutMs: 320_000, expectedEnvironmentPairingRevision: workspace.pairingRevision, signal }
  )
  ensureCurrent(workspace, signal)
  const graph = projectGraphSchema.parse(response)
  createModuleIndex(graph, workspace.worktreePath)
  return { graph, truncated: false, provider }
}

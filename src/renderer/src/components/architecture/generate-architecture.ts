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
import {
  architectureScanRoot,
  type ArchitectureWorkspace,
  type GraphProvider
} from './architecture-snapshot'
import type {
  SearchFileResult,
  SearchOptions
} from '../../../../shared/file-search/code-search-types'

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

function scopeRemoteSearchOptions(options: SearchOptions, subpath: string): SearchOptions {
  if (!subpath) {
    return options
  }
  const extensions = '**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,astro,vue,svelte,py}'
  const includePattern = options.includePattern
    ? `${subpath}/${options.includePattern}`
    : `${subpath}/${extensions}`
  const excludePattern = options.excludePattern
    ? options.excludePattern
        .split(',')
        .map((part) => {
          const trimmed = part.trim()
          if (!trimmed || trimmed.startsWith('**/')) {
            return trimmed
          }
          return `${subpath}/${trimmed}`
        })
        .filter(Boolean)
        .join(',')
    : undefined
  return { ...options, includePattern, ...(excludePattern ? { excludePattern } : {}) }
}

function remapRemoteSearchFiles(
  files: readonly SearchFileResult[],
  worktreePath: string,
  scanRoot: string
): SearchFileResult[] {
  return files.flatMap((file) => {
    const relativePath = relativePathInsideRoot(
      scanRoot,
      resolveRuntimePath(worktreePath, file.relativePath)
    )
    return relativePath ? [{ ...file, relativePath }] : []
  })
}

async function readProjectGraph(workspace: ArchitectureWorkspace, signal: AbortSignal) {
  const scanRoot = architectureScanRoot(workspace)
  const context = { ...workspace, expectedEnvironmentPairingRevision: workspace.pairingRevision }
  const filePath = resolveRuntimePath(scanRoot, PROJECT_FILE)
  const relativePath = relativePathInsideRoot(workspace.worktreePath, filePath) || PROJECT_FILE
  try {
    const metadata = await statRuntimePath(context, filePath)
    if (metadata.isDirectory || metadata.size > PROJECT_FILE_LIMIT) {
      throw new Error('Invalid project file size')
    }
    ensureCurrent(workspace, signal)
    const file = await readRuntimeFileContent({ ...context, filePath, relativePath })
    if (file.isBinary || file.content.length > PROJECT_FILE_LIMIT) {
      throw new Error('Invalid project file')
    }
    const graph = projectGraphSchema.parse(JSON.parse(file.content))
    createModuleIndex(graph, scanRoot)
    const paths = architectureEvidencePaths(graph)
    await mapWithConcurrency([...paths], 4, async (path) => {
      ensureCurrent(workspace, signal)
      const stat = await statRuntimePath(context, resolveRuntimePath(scanRoot, path))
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
  const scanRoot = architectureScanRoot(workspace)
  const isRemoteEnvironment = workspace.target.kind === 'environment'
  const subpath = relativePathInsideRoot(workspace.worktreePath, scanRoot) || ''
  const context = { ...workspace, expectedEnvironmentPairingRevision: workspace.pairingRevision }
  const listingBase = isRemoteEnvironment ? workspace.worktreePath : scanRoot
  const listing = await listRuntimeFiles(context, {
    rootPath: listingBase,
    includeIgnored: false,
    ...(workspace.excludePaths?.length ? { excludePaths: [...workspace.excludePaths] } : {}),
    maxResults: FILE_LIMIT,
    signal
  })
  ensureCurrent(workspace, signal)
  const paths = listing.flatMap(
    (file) => relativePathInsideRoot(scanRoot, resolveRuntimePath(listingBase, file)) || []
  )
  if (preferProject && paths.includes(PROJECT_FILE)) {
    return readProjectGraph(workspace, signal)
  }
  const { modules, truncated } = groupSourceFiles(paths)
  if (!modules.length) {
    return null
  }
  const targets = changedImportTargets(scanRoot, paths, changes)
  const results = await mapWithConcurrency(
    importSearches(scanRoot, modules, paths, targets),
    2,
    (options) => {
      ensureCurrent(workspace, signal)
      const scoped =
        isRemoteEnvironment && subpath ? scopeRemoteSearchOptions(options, subpath) : options
      return searchRuntimeFiles(context, scoped, signal).catch(() => {
        ensureCurrent(workspace, signal)
        return { truncated: true, files: [] }
      })
    }
  )
  ensureCurrent(workspace, signal)
  const rawSearchFiles = results.flatMap((result) => result.files)
  const searchFiles =
    isRemoteEnvironment && subpath
      ? remapRemoteSearchFiles(rawSearchFiles, workspace.worktreePath, scanRoot)
      : rawSearchFiles
  const imports = findImportDependencies(scanRoot, paths, modules, searchFiles, targets)
  const graph = projectGraphSchema.parse({
    version: 1,
    modules,
    dependencies: imports.dependencies,
    references: imports.references
  })
  createModuleIndex(graph, scanRoot)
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
  const scanRoot = architectureScanRoot(workspace)
  const subpath = relativePathInsideRoot(workspace.worktreePath, scanRoot) || ''
  const response = await callRuntimeRpc<unknown>(
    workspace.target,
    'project.architecture.analyze',
    {
      worktree: toRuntimeWorktreeSelector(workspace.worktreeId),
      agent: provider,
      language,
      ...(subpath ? { subpath } : {})
    },
    { timeoutMs: 320_000, expectedEnvironmentPairingRevision: workspace.pairingRevision, signal }
  )
  ensureCurrent(workspace, signal)
  const graph = projectGraphSchema.parse(response)
  createModuleIndex(graph, scanRoot)
  return { graph, truncated: false, provider }
}

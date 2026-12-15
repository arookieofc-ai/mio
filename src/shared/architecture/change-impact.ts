import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath,
  relativePathInsideRoot
} from '../file-access/cross-platform-path'
import {
  lookupModule,
  type FileReference,
  type ProjectDependency,
  type ProjectGraph
} from './project-graph'

export type ChangedFile = {
  path: string
  oldPath?: string
  status?: string
  added?: number
  removed?: number
}

export function changedFilePaths(file: ChangedFile) {
  return file.oldPath && file.status !== 'copied' ? [file.path, file.oldPath] : [file.path]
}

export type ImpactRoute = { changed: string; via: ProjectDependency[] }
export type ModuleImpact = {
  files: ChangedFile[]
  routes: ImpactRoute[]
  references: FileReference[]
}
export type ChangeImpact = {
  byId: Map<string, ModuleImpact>
  files: ChangedFile[]
  unmapped: ChangedFile[]
  direct: number
  indirect: number
}

export function createModuleIndex(graph: ProjectGraph, root: string) {
  const key = (path: string) => normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  const owners = new Map<string, string>()
  for (const mod of graph.modules) {
    for (const path of mod.paths) {
      const normalized = key(path)
      if (owners.has(normalized)) {
        throw new Error('Ambiguous module path')
      }
      owners.set(normalized, mod.id)
    }
  }
  const match = (path: string) => {
    const absolute = resolveRuntimePath(root, path)
    return relativePathInsideRoot(root, absolute)
      ? lookupModule(owners, normalizeRuntimePathForComparison(absolute))
      : undefined
  }
  for (const item of [...graph.modules, ...graph.dependencies]) {
    if (match(item.source.path) !== ('id' in item ? item.id : item.from)) {
      throw new Error('Source owner mismatch')
    }
  }
  return match
}

// An edge A → B means A uses B. Walk callers, once per changed module, retaining shortest evidence chains.
export function analyzeChanges(
  graph: ProjectGraph,
  root: string,
  changes: readonly ChangedFile[]
): ChangeImpact {
  const owner = createModuleIndex(graph, root)
  const byId = new Map<string, ModuleImpact>()
  const callers = new Map<string, ProjectDependency[]>()
  const unmapped: ChangedFile[] = []
  for (const edge of graph.dependencies) {
    const list = callers.get(edge.to) ?? []
    list.push(edge)
    callers.set(edge.to, list)
  }
  const unique = new Map<string, ChangedFile>()
  const changedPaths = new Set<string>()
  const normalize = (path: string) =>
    normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  for (const file of changes) {
    const key = normalize(file.path)
    if (!unique.has(key) || file.oldPath) {
      unique.set(key, file)
    }
  }
  for (const file of unique.values()) {
    const paths = changedFilePaths(file)
    for (const path of paths) {
      changedPaths.add(normalize(path))
    }
    const matched = new Set(paths.map(owner))
    for (const id of matched) {
      if (!id) {
        unmapped.push(file)
        continue
      }
      const impact: ModuleImpact = byId.get(id) ?? { files: [], routes: [], references: [] }
      impact.files.push(file)
      byId.set(id, impact)
    }
  }
  const changedIds = [...byId.keys()]
  for (const changed of changedIds) {
    const seen = new Set([changed])
    const queue: { id: string; via: ProjectDependency[] }[] = [{ id: changed, via: [] }]
    for (const current of queue) {
      for (const edge of callers.get(current.id) ?? []) {
        if (seen.has(edge.from)) {
          continue
        }
        seen.add(edge.from)
        const via = [edge, ...current.via]
        const impact: ModuleImpact = byId.get(edge.from) ?? {
          files: [],
          routes: [],
          references: []
        }
        impact.routes.push({ changed, via })
        byId.set(edge.from, impact)
        queue.push({ id: edge.from, via })
      }
    }
  }
  for (const ref of graph.references ?? []) {
    if (!changedPaths.has(normalize(ref.target))) {
      continue
    }
    for (const id of new Set([owner(ref.source.path), owner(ref.target)])) {
      if (id) {
        byId.get(id)?.references.push(ref)
      }
    }
  }
  return {
    byId,
    files: Array.from(unique.values()),
    unmapped,
    direct: changedIds.length,
    indirect: byId.size - changedIds.length
  }
}

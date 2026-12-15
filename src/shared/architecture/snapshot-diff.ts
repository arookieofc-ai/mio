import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../file-access/cross-platform-path'
import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  projectGraphSchema,
  type FileReference,
  type ProjectDependency,
  type ProjectModule
} from './project-graph'

export const snapshotSchema = lazyZodSchema(() =>
  z.object({
    graph: projectGraphSchema,
    provider: z.enum(['scan', 'project', 'codex', 'claude']),
    created: z.number().int().nonnegative().max(8_640_000_000_000_000),
    head: z.string().optional(),
    truncated: z.boolean()
  })
)
export type ArchitectureSnapshot = z.infer<typeof snapshotSchema>

type Difference<T> = { added: T[]; removed: T[] }
export type ModuleRevision = {
  before: ProjectModule
  after: ProjectModule
  paths: Difference<string>
}
export type SnapshotDiff = {
  modules: Difference<ProjectModule> & { changed: ModuleRevision[] }
  dependencies: Difference<ProjectDependency>
  references: Difference<FileReference> | null
  successors: ReadonlyMap<string, string>
}

function difference<T>(
  before: readonly T[],
  after: readonly T[],
  key: (item: T) => string,
  previousKey = key
): Difference<T> {
  const previous = new Map(before.map((item) => [previousKey(item), item]))
  const current = new Map(after.map((item) => [key(item), item]))
  return {
    added: [...current].filter(([id]) => !previous.has(id)).map(([, item]) => item),
    removed: [...previous].filter(([id]) => !current.has(id)).map(([, item]) => item)
  }
}

export function compareSnapshots(
  baseline: ArchitectureSnapshot,
  target: ArchitectureSnapshot,
  root: string
): SnapshotDiff {
  const before = baseline.graph
  const after = target.graph
  const stableIds = baseline.provider === 'project' && target.provider === 'project'
  const pathKey = (path: string) =>
    normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  const ownership = (mod: ProjectModule) => JSON.stringify(mod.paths.map(pathKey).sort())
  const successors = new Map<string, string>()
  const remaining = new Map(after.modules.map((mod) => [mod.id, mod]))
  const changed: ModuleRevision[] = []
  const pair = (left: ProjectModule, right: ProjectModule) => {
    successors.set(left.id, right.id)
    remaining.delete(right.id)
    const paths = difference(left.paths, right.paths, pathKey)
    if (
      paths.added.length ||
      paths.removed.length ||
      left.label !== right.label ||
      pathKey(left.source.path) !== pathKey(right.source.path)
    ) {
      changed.push({ before: left, after: right, paths })
    }
  }
  // Only a project-supplied map guarantees identity across runs. Scanner IDs are ranks.
  if (stableIds) {
    for (const mod of before.modules) {
      const current = remaining.get(mod.id)
      if (current) {
        pair(mod, current)
      }
    }
  }
  const entry = (mod: ProjectModule) => pathKey(mod.source.path)
  for (const key of [ownership, entry]) {
    const unmatched = new Map([...remaining.values()].map((mod) => [key(mod), mod]))
    for (const mod of before.modules) {
      if (successors.has(mod.id)) {
        continue
      }
      const current = unmatched.get(key(mod))
      if (current) {
        pair(mod, current)
      }
    }
  }
  const modules = {
    changed,
    added: [...remaining.values()],
    removed: before.modules.filter((mod) => !successors.has(mod.id))
  }
  const dependencies = difference(
    before.dependencies,
    after.dependencies,
    (edge) => JSON.stringify([edge.from, edge.to]),
    (edge) =>
      successors.has(edge.from) && successors.has(edge.to)
        ? JSON.stringify([successors.get(edge.from), successors.get(edge.to)])
        : `removed:${JSON.stringify([edge.from, edge.to])}`
  )
  const references =
    before.references && after.references
      ? difference(before.references, after.references, (ref) =>
          JSON.stringify([pathKey(ref.source.path), pathKey(ref.target)])
        )
      : null
  return { modules, dependencies, references, successors }
}

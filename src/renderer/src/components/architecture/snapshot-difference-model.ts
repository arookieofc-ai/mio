import type {
  ArchitectureSource,
  ProjectGraph,
  ProjectDependency
} from '../../../../shared/architecture/project-graph'
import { createModuleIndex } from '../../../../shared/architecture/change-impact'
import {
  compareSnapshots,
  type ArchitectureSnapshot
} from '../../../../shared/architecture/snapshot-diff'

export type DifferenceKind = 'modules' | 'dependencies' | 'references'
export type Marker = 'added' | 'removed' | 'changed'
export type DiagramMarkers = {
  modules: Map<string, Marker>
  edges: Map<ProjectDependency, Marker>
}
type Row = {
  kind: DifferenceKind
  change: Marker
  label: string
  detail?: string
  source: ArchitectureSource
  ids: string[]
}

export function snapshotDifferenceModel(
  before: ArchitectureSnapshot,
  after: ArchitectureSnapshot,
  root: string
) {
  const diff = compareSnapshots(before, after, root)
  const rows: Row[] = []
  const markers: DiagramMarkers = { modules: new Map(), edges: new Map() }
  // A newly added module can reuse an old scan ID. Keep removed nodes in their own namespace.
  const previous = (id: string) => diff.successors.get(id) ?? `old:${id}`
  const nodes = [
    ...after.graph.modules,
    ...diff.modules.removed.map((mod) => ({ ...mod, id: previous(mod.id) }))
  ]
  for (const { before: old, after: next, paths } of diff.modules.changed) {
    const details = [
      ...paths.added.map((path) => `+ ${path}`),
      ...paths.removed.map((path) => `− ${path}`)
    ]
    if (old.source.path !== next.source.path) {
      details.unshift(`${old.source.path} → ${next.source.path}`)
    }
    rows.push({
      kind: 'modules',
      change: 'changed',
      label: old.label === next.label ? next.label : `${old.label} → ${next.label}`,
      detail: details.join(' · '),
      source: next.source,
      ids: [next.id]
    })
    markers.modules.set(next.id, 'changed')
  }
  const references = new Set<string>()
  for (const change of ['added', 'removed'] as const) {
    const graph = change === 'added' ? after.graph : before.graph
    const owner = createModuleIndex(graph, root)
    const id = (key: string) => (change === 'added' ? key : previous(key))
    const labels = new Map(graph.modules.map((mod) => [mod.id, mod.label]))
    for (const mod of diff.modules[change]) {
      rows.push({
        kind: 'modules',
        change,
        label: mod.label,
        detail: mod.paths.join(' · '),
        source: mod.source,
        ids: [id(mod.id)]
      })
      markers.modules.set(id(mod.id), change)
    }
    for (const edge of diff.dependencies[change]) {
      const from = id(edge.from)
      const to = id(edge.to)
      rows.push({
        kind: 'dependencies',
        change,
        label: `${labels.get(edge.from)} → ${labels.get(edge.to)}`,
        source: edge.source,
        detail: edge.label,
        ids: [from, to]
      })
      markers.edges.set({ ...edge, from, to }, change)
    }
    for (const ref of diff.references?.[change] ?? []) {
      const from = id(owner(ref.source.path)!)
      const to = id(owner(ref.target)!)
      rows.push({
        kind: 'references',
        change,
        label: `${ref.source.path} → ${ref.target}`,
        source: ref.source,
        ids: [from, to]
      })
      references.add(`${from}>${to}`)
    }
  }
  const included = new Set(rows.flatMap((row) => row.ids))
  for (const edge of markers.edges.keys()) {
    references.delete(`${edge.from}>${edge.to}`)
  }
  const context = after.graph.dependencies.filter((edge) =>
    references.has(`${edge.from}>${edge.to}`)
  )
  const graph: ProjectGraph = {
    version: 1,
    modules: nodes.filter((mod) => included.has(mod.id)),
    dependencies: [...markers.edges.keys(), ...context]
  }
  return { graph, markers, rows, hasReferences: diff.references !== null }
}

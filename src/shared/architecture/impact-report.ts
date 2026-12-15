import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../file-access/cross-platform-path'
import {
  analyzeChanges,
  changedFilePaths,
  type ChangeImpact,
  type ChangedFile
} from './change-impact'
import {
  isArchitecturePath,
  type FileReference,
  type ProjectDependency,
  type ProjectGraph
} from './project-graph'
import { compareSnapshots, type ArchitectureSnapshot } from './snapshot-diff'

export type ReportScope = {
  kind: 'session' | 'working' | 'commit'
  sessionNumber?: number
  turnNumber?: number
  head?: string
}

type ReportInput = {
  scope: ReportScope
  root: string
  snapshot: ArchitectureSnapshot
  baseline?: ArchitectureSnapshot
  files: readonly ChangedFile[]
  truncated: boolean
  overlaps?: ReadonlyMap<string, number>
  turnStarts?: { first: number; last: number }
}

function snapshotInfo({ provider, head, created, truncated }: ArchitectureSnapshot) {
  return { provider, head, created, truncated }
}

function impactModules(graph: ProjectGraph, impact: ChangeImpact) {
  const labels = new Map(graph.modules.map((mod) => [mod.id, mod.label]))
  return graph.modules.flatMap((mod) => {
    const entry = impact.byId.get(mod.id)
    if (!entry) {
      return []
    }
    return [
      {
        id: mod.id,
        label: mod.label,
        source: mod.source,
        direct: entry.files.length > 0,
        checks: mod.checks,
        routes: entry.routes.map(({ via, changed }) => ({
          changed,
          via,
          labels: [mod.label, ...via.map((edge) => labels.get(edge.to)!)]
        }))
      }
    ]
  })
}

function impactedReferences(impact: ChangeImpact) {
  return [...new Set([...impact.byId.values()].flatMap((item) => item.references))]
}

function relatedEdges(graph: ProjectGraph, edges: ProjectDependency[], impact: ChangeImpact) {
  const labels = new Map(graph.modules.map((mod) => [mod.id, mod.label]))
  return edges
    .filter(
      ({ from, to }) => impact.byId.get(from)?.files.length || impact.byId.get(to)?.files.length
    )
    .map((edge) => ({ ...edge, caller: labels.get(edge.from)!, dependency: labels.get(edge.to)! }))
}

function compareImpact(
  baseline: ArchitectureSnapshot,
  snapshot: ArchitectureSnapshot,
  root: string,
  current: ChangeImpact
) {
  const previous = analyzeChanges(baseline.graph, root, current.files)
  const diff = compareSnapshots(baseline, snapshot, root)
  const lost = impactModules(baseline.graph, previous).filter((mod) => {
    const next = diff.successors.get(mod.id)
    return !next || !current.byId.has(next)
  })
  const pathKey = (path: string) =>
    normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  const paths = new Set(current.files.flatMap(changedFilePaths).map(pathKey))
  const related = (ref: FileReference) =>
    paths.has(pathKey(ref.source.path)) || paths.has(pathKey(ref.target))
  return {
    baseline: snapshotInfo(baseline),
    providerChanged: baseline.provider !== snapshot.provider,
    baselineOnly: lost,
    baselineReferences: (diff.references?.removed ?? baseline.graph.references ?? []).filter(
      related
    ),
    addedReferences: diff.references?.added.filter(related) ?? [],
    referencesComparable: diff.references !== null,
    addedDependencies: relatedEdges(snapshot.graph, diff.dependencies.added, current),
    removedDependencies: relatedEdges(baseline.graph, diff.dependencies.removed, previous),
    addedModules: diff.modules.added
      .filter((mod) => current.byId.get(mod.id)?.files.length)
      .map((mod) => mod.label),
    removedModules: diff.modules.removed
      .filter((mod) => previous.byId.get(mod.id)?.files.length)
      .map((mod) => mod.label),
    changedModules: diff.modules.changed
      .filter(
        ({ before, after }) =>
          previous.byId.get(before.id)?.files.length || current.byId.get(after.id)?.files.length
      )
      .map(({ before, after }) => ({ before: before.label, after: after.label }))
  }
}

type SuggestedCheck =
  | { kind: 'overlap' | 'unmapped' | 'previous-callers' }
  | { kind: 'module'; moduleId: string; text: string }
  | { kind: 'route'; moduleId: string; labels: string[] }
  | { kind: 'entry'; moduleId: string; path: string }

function suggestedChecks(
  modules: ReturnType<typeof impactModules>,
  comparison: ReturnType<typeof compareImpact> | null,
  overlaps: number,
  unmapped: number
) {
  const checks: SuggestedCheck[] = []
  if (overlaps) {
    checks.push({ kind: 'overlap' })
  }
  if (unmapped) {
    checks.push({ kind: 'unmapped' })
  }
  if (
    comparison?.baselineOnly.length ||
    comparison?.baselineReferences.length ||
    comparison?.removedDependencies.length
  ) {
    checks.push({ kind: 'previous-callers' })
  }
  for (const mod of modules) {
    const moduleId = mod.id
    if (mod.checks.length) {
      for (const text of mod.checks) {
        checks.push({ kind: 'module', moduleId, text })
      }
    } else if (mod.routes.length) {
      checks.push({ kind: 'route', moduleId, labels: mod.routes[0].labels })
    } else {
      checks.push({ kind: 'entry', moduleId, path: mod.source.path })
    }
  }
  return checks.map((check) => ({ ...check, status: 'not-run' as const }))
}

export function buildImpactReport({
  root,
  scope,
  files,
  snapshot,
  baseline,
  truncated,
  overlaps,
  turnStarts
}: ReportInput) {
  const impact = analyzeChanges(snapshot.graph, root, files)
  const absolute = (path: string) => resolveRuntimePath(root, path)
  const relative = (path: string) => {
    const local = relativePathInsideRoot(root, absolute(path))
    return local && isArchitecturePath(local) ? local : null
  }
  const owners = new Map<ChangedFile, string[]>()
  for (const [id, entry] of impact.byId) {
    for (const file of entry.files) {
      const ids = owners.get(file) ?? []
      ids.push(id)
      owners.set(file, ids)
    }
  }
  const unmapped = new Set(impact.unmapped)
  const reportFiles = impact.files.map((file) => ({
    path: relative(file.path),
    oldPath: file.oldPath ? relative(file.oldPath) : undefined,
    status: file.status,
    added: file.added,
    removed: file.removed,
    owners: owners.get(file) ?? [],
    unmapped: unmapped.has(file),
    otherSessions: overlaps?.get(normalizeRuntimePathForComparison(absolute(file.path))) ?? 0
  }))
  const modules = impactModules(snapshot.graph, impact)
  const comparison = baseline ? compareImpact(baseline, snapshot, root, impact) : null
  const overlapCount = reportFiles.filter((file) => file.otherSessions > 0).length
  return {
    version: 1 as const,
    scope: {
      kind: scope.kind,
      sessionNumber: scope.sessionNumber,
      turnNumber: scope.turnNumber,
      head: scope.head
    },
    snapshot: snapshotInfo(snapshot),
    stale: Boolean(scope.head && snapshot.head && scope.head !== snapshot.head),
    timing:
      scope.kind === 'session' && turnStarts
        ? {
            snapshotPredatesTurn: snapshot.created < turnStarts.last,
            baselineAfterTurnStart: baseline ? baseline.created >= turnStarts.first : null
          }
        : null,
    truncated: truncated || snapshot.truncated || Boolean(baseline?.truncated),
    changesTruncated: truncated,
    summary: {
      files: reportFiles.length,
      direct: impact.direct,
      indirect: impact.indirect,
      unmapped: unmapped.size,
      overlaps: overlapCount
    },
    files: reportFiles,
    modules,
    references: impactedReferences(impact),
    comparison,
    suggestedChecks: suggestedChecks(modules, comparison, overlapCount, unmapped.size)
  }
}

export type ImpactReport = ReturnType<typeof buildImpactReport>

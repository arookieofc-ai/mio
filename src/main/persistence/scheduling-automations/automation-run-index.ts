import type { AutomationRun } from '../../../shared/automations/history/automation-run'

type RunsByAutomation = ReadonlyMap<string, readonly AutomationRun[]>
type SingleLookup = { id: string; matches: readonly AutomationRun[] }
const indexes = new WeakMap<readonly AutomationRun[], RunsByAutomation | SingleLookup>()

export function groupAutomationRuns(runs: readonly AutomationRun[]): RunsByAutomation {
  const index = indexes.get(runs)
  if (index && !('matches' in index)) {
    return index
  }
  const grouped = Map.groupBy(runs, (run) => run.automationId)
  indexes.set(runs, grouped)
  return grouped
}

export function runsForAutomation(
  runs: readonly AutomationRun[],
  automationId: string
): readonly AutomationRun[] {
  const index = indexes.get(runs)
  if (!index) {
    const matches = runs.filter((run) => run.automationId === automationId)
    indexes.set(runs, { id: automationId, matches })
    return matches
  }
  if ('matches' in index) {
    return index.id === automationId
      ? index.matches
      : (groupAutomationRuns(runs).get(automationId) ?? [])
  }
  return index.get(automationId) ?? []
}

export function selectedAutomationRuns(
  runs: readonly AutomationRun[],
  ids: readonly string[]
): RunsByAutomation {
  const wanted = new Set(ids)
  if (!wanted.size) {
    return new Map()
  }
  if (wanted.size === 1) {
    const id = ids[0]!
    const matches = runsForAutomation(runs, id)
    return matches.length ? new Map([[id, matches]]) : new Map()
  }
  const index = indexes.get(runs)
  if (index && !('matches' in index)) {
    const selected = new Map<string, readonly AutomationRun[]>()
    for (const [id, entries] of index) {
      if (wanted.has(id)) {
        selected.set(id, entries)
      }
    }
    return selected
  }
  return Map.groupBy(
    runs.filter((run) => wanted.has(run.automationId)),
    (run) => run.automationId
  )
}

import {
  registerPreferredOccurrence,
  type WorktreeOccurrence
} from '../../../../../../shared/sidebar-list/lineage/worktree-occurrence-plan'
import { hasAnyLineageSource } from '../../../../../../shared/sidebar-list/lineage/pinned-section-worktrees'
import type { Row } from '../../../../../../shared/sidebar-list/row-types'
import type { SidebarOccurrenceSection } from '../../../../../../shared/sidebar-list/sections/sidebar-row-plan-sections'
import {
  planSidebarRows,
  type SidebarRowPlanInputs
} from '../../../../../../shared/sidebar-list/sidebar-row-plan'
import { refreshRenderedLineageRanges } from '../../../../../../shared/sidebar-list/worktree-lineage-range'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { createActivityRowReplacer, getActivityReplacements } from './compute-visible-worktrees'
import { carrySidebarRowLayout, getCachedWorktreeRowIndex, refreshMemberRows } from './render-row'
import {
  hasUniqueLabelKeys,
  orderRecentSections,
  recordProjectMemberOrder,
  reorderFlatProjectMembers,
  reorderProjectRows
} from './window-sidebar-project-order'

type Inputs = Omit<SidebarRowPlanInputs, 'worktrees' | 'worktreeMap'>
type RowPlan = ReturnType<typeof planSidebarRows>
type Occurrence = WorktreeOccurrence<Worktree>
type Occurrences = RowPlan['occurrencePlan']
type Rendered = { collapsed: Set<string>; rows: Row[]; occurrencePlan: Occurrences }

function replaceChanged<Item>(items: Item[], replace: (item: Item) => Item): Item[]
function replaceChanged<Item>(
  items: readonly Item[],
  replace: (item: Item) => Item
): readonly Item[]
function replaceChanged<Item>(
  items: readonly Item[],
  replace: (item: Item) => Item
): readonly Item[] {
  let next: Item[] | undefined
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    const replacement = replace(item)
    if (replacement !== item) {
      next ??= items.slice()
      next[index] = replacement
    }
  }
  return next ?? items
}

function indexOccurrences(
  sections: readonly SidebarOccurrenceSection[],
  bySection: Occurrences['bySection']
): Occurrences {
  let preferred: Map<string, Occurrence> | undefined
  return {
    sections,
    bySection,
    get preferredByIdentity() {
      if (!preferred) {
        preferred = new Map()
        for (const entries of bySection.values()) {
          for (const entry of entries) {
            registerPreferredOccurrence(preferred, getWorktreeHostIdentity(entry.row), entry)
          }
        }
      }
      return preferred
    }
  }
}

function refreshOccurrences(
  previous: Occurrences,
  updates: ReadonlyMap<Worktree, Worktree>,
  inputs: Inputs
) {
  const changed = new Map<Occurrence, Occurrence>()
  if (!updates.size) {
    return { occurrencePlan: previous, changed }
  }
  const replace = createActivityRowReplacer(updates)
  const changedSections: SidebarOccurrenceSection[] = []
  const sections = replaceChanged(previous.sections, (section) => {
    const { group } = section
    const items = replace(group.items)
    const ordered = section.items === group.items ? items : replace(section.items)
    const activity =
      group.activityItems === group.items
        ? items
        : group.activityItems && replace(group.activityItems)
    if (items === group.items && ordered === section.items && activity === group.activityItems) {
      return section
    }
    if (ordered !== section.items) {
      changedSections.push(section)
    }
    const updated = { ...group, items }
    if (activity) {
      updated.activityItems = activity
    }
    return { ...section, items: ordered, group: updated }
  })
  const replaceOccurrence = (entry: Occurrence) => {
    const row = updates.get(entry.row) ?? entry.row
    const parent = entry.parent && (changed.get(entry.parent) ?? entry.parent)
    if (row === entry.row && parent === entry.parent) {
      return entry
    }
    const next = { ...entry, row, parent }
    changed.set(entry, next)
    return next
  }
  if (sections === previous.sections) {
    return { occurrencePlan: previous, changed }
  }
  const ordered =
    inputs.projectOrderBy === 'recent'
      ? orderRecentSections(sections, previous.sections, inputs.repoOrder)
      : sections
  const reordered = ordered !== sections
  const bySection = new Map(reordered ? undefined : previous.bySection)
  if (reordered) {
    for (const { key } of ordered) {
      bySection.set(key, previous.bySection.get(key)!)
    }
  }
  const single = updates.size === 1 ? updates.keys().next().value : undefined
  for (const { key, items } of changedSections) {
    const entries = previous.bySection.get(key)!
    if (single && entries.length === items.length) {
      const index = items.indexOf(single)
      const entry = entries[index]
      if (entry?.row === single && !entry.childCount) {
        const next = entries.slice()
        next[index] = replaceOccurrence(entry)
        bySection.set(key, next)
        continue
      }
    }
    bySection.set(key, replaceChanged(entries, replaceOccurrence))
  }
  return { occurrencePlan: indexOccurrences(ordered, bySection), changed, reordered }
}

function refreshRows(rows: Row[], changed: ReadonlyMap<Occurrence, Occurrence>): Row[] {
  if (!changed.size) {
    return rows
  }
  let next: Row[] | undefined
  for (const [before, occurrence] of changed) {
    const index = getCachedWorktreeRowIndex(rows, before.key)
    const item = index === undefined ? undefined : rows[index]
    if (index === undefined || item?.type !== 'item' || item.occurrence !== before) {
      return refreshUnindexedRows(rows, changed)
    }
    next ??= rows.slice()
    next[index] = { ...item, occurrence, worktree: occurrence.row }
  }
  return next ?? rows
}

function refreshUnindexedRows(rows: Row[], changed: ReadonlyMap<Occurrence, Occurrence>): Row[] {
  if (changed.size === 1) {
    const [before, occurrence] = changed.entries().next().value!
    for (let index = 0; index < rows.length; index++) {
      const item = rows[index]
      if (item.type === 'item' && item.occurrence === before) {
        const next = rows.slice()
        next[index] = { ...item, occurrence, worktree: occurrence.row }
        return next
      }
    }
    return rows
  }
  return replaceChanged(rows, (item) => {
    if (item.type !== 'item' || !item.occurrence) {
      return item
    }
    const occurrence = changed.get(item.occurrence)
    return occurrence ? { ...item, occurrence, worktree: occurrence.row } : item
  })
}

type Snapshot = {
  worktrees: Worktree[]
  allWorktrees: readonly Worktree[]
  occurrencePlan: Occurrences
  renderLayout: RowPlan['render']
  allowReorder: boolean
  rendered?: Rendered
}

function bindLayout(
  snapshot: Snapshot,
  prior?: Rendered,
  update?: { changed: ReadonlyMap<Occurrence, Occurrence>; reordered?: boolean } | 'members'
) {
  const { occurrencePlan } = snapshot
  const activity = update === 'members' ? undefined : update
  return {
    occurrencePlan,
    render(collapsed: Set<string>) {
      let rows: Row[] | undefined
      if (
        prior?.collapsed === collapsed &&
        activity &&
        (!activity.reordered || snapshot.allowReorder) &&
        refreshRenderedLineageRanges(
          prior.occurrencePlan,
          occurrencePlan,
          activity.reordered ? undefined : activity.changed
        )
      ) {
        const ordered = activity.reordered
          ? reorderProjectRows(prior.rows, prior.occurrencePlan.sections, occurrencePlan.sections)
          : prior.rows
        if (ordered) {
          rows = refreshRows(ordered, activity.changed)
          carrySidebarRowLayout(ordered, rows)
        }
      }
      if (
        update === 'members' &&
        prior?.collapsed === collapsed &&
        refreshRenderedLineageRanges(prior.occurrencePlan, occurrencePlan)
      ) {
        rows = refreshMemberRows(prior.rows, prior.occurrencePlan, occurrencePlan)
      }
      rows ??= snapshot.renderLayout(collapsed, occurrencePlan)
      if (!activity && prior?.collapsed === collapsed && rows !== prior.rows) {
        recordProjectMemberOrder(prior.rows, rows)
      }
      snapshot.rendered = { collapsed, rows, occurrencePlan }
      return rows
    }
  }
}

export function createWindowSidebarRowPlanner(inputs: Inputs) {
  let previous: Snapshot | undefined
  return (
    worktrees: Worktree[],
    worktreeMap: ReadonlyMap<string, Worktree>,
    allWorktrees: readonly Worktree[]
  ) => {
    if (inputs.groupBy !== 'repo') {
      return planSidebarRows({ ...inputs, worktrees, worktreeMap })
    }
    const changes = previous && getActivityReplacements(previous.worktrees, worktrees)
    if (previous && changes && getActivityReplacements(previous.allWorktrees, allWorktrees)) {
      const prior =
        inputs.projectOrderBy === 'manual' || !inputs.projectGroups.length
          ? previous.rendered
          : undefined
      const { occurrencePlan, changed, reordered } = refreshOccurrences(
        previous.occurrencePlan,
        changes,
        inputs
      )
      previous = {
        worktrees,
        allWorktrees,
        occurrencePlan,
        renderLayout: previous.renderLayout,
        allowReorder: previous.allowReorder
      }
      return bindLayout(previous, prior, { changed, reordered })
    }
    const prior = previous?.allWorktrees === allWorktrees ? previous.rendered : undefined
    if (
      prior &&
      previous &&
      previous.worktrees.length === worktrees.length &&
      inputs.repoOrder &&
      !inputs.projectGroups.length &&
      (worktreeMap.size === allWorktrees.length ||
        !hasAnyLineageSource(allWorktrees, inputs.lineageById, inputs.lineageParentIdentities))
    ) {
      const reordered = reorderFlatProjectMembers(previous.occurrencePlan, worktrees, inputs.sortBy)
      if (reordered) {
        previous = {
          ...previous,
          worktrees,
          occurrencePlan: indexOccurrences(reordered.sections, reordered.bySection),
          rendered: undefined
        }
        return bindLayout(previous, prior, 'members')
      }
    }
    const { occurrencePlan, render } = planSidebarRows({ ...inputs, worktrees, worktreeMap })
    const allowReorder =
      inputs.projectOrderBy === 'recent' &&
      !inputs.projectGroups.length &&
      hasUniqueLabelKeys(occurrencePlan.sections)
    previous = { worktrees, allWorktrees, occurrencePlan, renderLayout: render, allowReorder }
    return bindLayout(previous, prior)
  }
}

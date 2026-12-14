import { getRepoDisplayLabelKey } from '../../../../../../shared/repository/appearance/repo-display-labels'
import { isFolderLaneSectionKey } from '../../../../../../shared/sidebar-list/folders/folder-workspace-occurrences'
import type { Row } from '../../../../../../shared/sidebar-list/row-types'
import type {
  WorktreeOccurrence,
  WorktreeOccurrencePlan
} from '../../../../../../shared/sidebar-list/lineage/worktree-occurrence-plan'
import { createRecentProjectComparator } from '../../../../../../shared/sidebar-list/sections/project-section-order'
import { orderMainWorktreeFirst } from '../../../../../../shared/sidebar-list/sections/section-order'
import type { SidebarOccurrenceSection } from '../../../../../../shared/sidebar-list/sections/sidebar-row-plan-sections'
import type { WorkspaceSortBy } from '../../../../../../shared/workspace-view/workspace-row-sort'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getProjectRowPermutation, recordProjectRowPermutation } from './project-row-permutation'
import { getCachedWorktreeRowIndex, getRenderRowKey, getSidebarLayoutRows } from './render-row'

type Sections = readonly SidebarOccurrenceSection[]

function projectEntry(section: SidebarOccurrenceSection) {
  return [section.key, section.group] as const
}

export function orderRecentSections(
  sections: Sections,
  previous: Sections,
  repoOrder: ReadonlyMap<string, number> | undefined
): Sections {
  const start = sections[0]?.placement === 'pinned' ? 1 : 0
  let end = sections.length
  while (end > start && isFolderLaneSectionKey(sections[end - 1].key)) {
    end--
  }
  let changed = -1
  for (let index = start; index < end; index++) {
    const current = sections[index].group
    const prior = previous[index].group
    if ((current.activityItems ?? current.items) === (prior.activityItems ?? prior.items)) {
      continue
    }
    if (changed !== -1) {
      const compare = createRecentProjectComparator(repoOrder)
      const entries = sections
        .slice(start, end)
        .map((section) => ({ section, entry: projectEntry(section) }))
      entries.sort((left, right) => compare(left.entry, right.entry))
      if (entries.every(({ section }, offset) => section === sections[start + offset])) {
        return sections
      }
      const next = sections.slice()
      for (const [offset, { section }] of entries.entries()) {
        next[start + offset] = section
      }
      return next
    }
    changed = index
  }
  if (changed === -1) {
    return sections
  }
  const compare = createRecentProjectComparator(repoOrder)
  const entry = projectEntry(sections[changed])
  let low = start
  let high = end - 1
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const candidate = middle < changed ? middle : middle + 1
    if (compare(entry, projectEntry(sections[candidate])) > 0) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  if (low === changed) {
    return sections
  }
  const next = sections.slice()
  next.splice(changed, 1)
  next.splice(low, 0, sections[changed])
  return next
}

export function reorderProjectRows(rows: Row[], previous: Sections, sections: Sections) {
  let end = sections.length
  while (end > 0 && sections[end - 1].key === previous[end - 1].key) {
    end--
  }
  const starts = new Map<string, number>()
  let limit = rows.length
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.type === 'header') {
      if (starts.size === end) {
        limit = index
        break
      }
      starts.set(row.key, index)
    }
  }
  const next = rows.slice()
  const sources = new Uint32Array(limit)
  let target = 0
  for (let position = 0; position < end; position++) {
    const start = starts.get(sections[position].key)
    if (start === undefined) {
      return undefined
    }
    starts.delete(sections[position].key)
    for (let index = start; index < limit; index++) {
      if (index > start && rows[index].type === 'header') {
        break
      }
      sources[target] = index
      next[target++] = rows[index]
    }
  }
  if (target !== limit) {
    return undefined
  }
  recordProjectRowPermutation(getSidebarLayoutRows(rows), next, sources)
  return next
}

export function hasUniqueLabelKeys(sections: Sections) {
  const keys = new Set<string>()
  for (const { group } of sections) {
    if (group.repo) {
      const key = getRepoDisplayLabelKey(group.repo)
      if (keys.has(key)) {
        return false
      }
      keys.add(key)
    }
  }
  return true
}

export function reorderFlatProjectMembers(
  previous: WorktreeOccurrencePlan<Worktree> & { sections: Sections },
  worktrees: readonly Worktree[],
  sortBy: WorkspaceSortBy
) {
  const byRepo = new Map<string, { items: Worktree[]; count: number; changed?: Worktree[] }>()
  for (const { group, placement } of previous.sections) {
    if (
      placement !== 'natural' ||
      group.repoIds.size !== 1 ||
      group.activityItems !== group.items
    ) {
      return undefined
    }
    const repoId = group.repoIds.values().next().value!
    if (byRepo.has(repoId)) {
      return undefined
    }
    byRepo.set(repoId, { items: group.items, count: 0 })
  }
  for (const row of worktrees) {
    const group = byRepo.get(row.repoId)
    if (!group || row.isPinned) {
      return undefined
    }
    const slot = group.count++
    if (group.items[slot] !== row) {
      group.changed ??= group.items.slice()
      group.changed[slot] = row
    }
  }
  const sections = previous.sections.slice()
  const bySection = new Map(previous.bySection)
  for (const [index, section] of sections.entries()) {
    const { key, group } = section
    const { count, changed: members } = byRepo.get(group.repoIds.values().next().value!)!
    if (count !== group.items.length) {
      return undefined
    }
    if (!members) {
      continue
    }
    const occurrences = previous.bySection.get(key)!
    if (occurrences.length !== members.length) {
      return undefined
    }
    const byRow = new Map(occurrences.map((entry) => [entry.row, entry]))
    const items = orderMainWorktreeFirst(members, sortBy)
    const ordered: WorktreeOccurrence<Worktree>[] = []
    for (const row of items) {
      const entry = byRow.get(row)
      if (!entry || entry.parent || entry.childCount) {
        return undefined
      }
      byRow.delete(row)
      const isLastChild = ordered.length === items.length - 1
      ordered.push(entry.isLastChild === isLastChild ? entry : { ...entry, isLastChild })
    }
    bySection.set(key, ordered)
    sections[index] = {
      ...section,
      items,
      group: { ...group, items: members, activityItems: members }
    }
  }
  return { sections, bySection }
}

export function recordProjectMemberOrder(previous: Row[], rows: Row[]) {
  if (previous.length !== rows.length) {
    return
  }
  const layout = getSidebarLayoutRows(previous)
  const sources = new Uint32Array(rows.length)
  const seen = new Uint8Array(rows.length)
  const headers = new Set<string>()
  let positions: Map<string, number> | undefined
  let sameGeometry = true
  let section: string | undefined
  let position = 0
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    const prior = previous[index]
    if (row === prior && row.type === 'item' && row.sectionKey === section) {
      sources[index] = index
      seen[index] = 1
      position++
      continue
    }
    if (row.type === 'header' && prior.type === 'header' && row.key === prior.key) {
      if (headers.has(row.key) || row.hostId !== prior.hostId) {
        return
      }
      headers.add(row.key)
      sameGeometry &&= row === prior
      section = row.key
      position = 0
      sources[index] = index
      continue
    }
    if (
      (row.type === 'pending-creation' ||
        row.type === 'imported-worktrees-card' ||
        row.type === 'new-external-worktrees-inbox') &&
      prior.type === row.type &&
      getRenderRowKey(row) === getRenderRowKey(prior)
    ) {
      sources[index] = index
      continue
    }
    if (
      row.type !== 'item' ||
      prior.type !== 'item' ||
      row.sectionKey !== section ||
      prior.sectionKey !== section
    ) {
      return
    }
    const source =
      prior.worktree === row.worktree ? index : getCachedWorktreeRowIndex(previous, row.rowKey)
    if (source === undefined || seen[source]) {
      return
    }
    const original = previous[source]
    if (
      original?.type !== 'item' ||
      original.worktree !== row.worktree ||
      original.rowKey !== row.rowKey ||
      original.sectionKey !== section ||
      original.depth !== row.depth ||
      original.groupDepth !== row.groupDepth ||
      original.lineageGroupKey !== row.lineageGroupKey ||
      original.lineageChildCount !== row.lineageChildCount ||
      original.lineageCollapsed !== row.lineageCollapsed
    ) {
      return
    }
    seen[source] = 1
    sources[index] = source
    sameGeometry &&=
      row.depth === prior.depth &&
      row.groupDepth === prior.groupDepth &&
      row.lineageCollapsed === prior.lineageCollapsed
    if (source !== index) {
      positions ??= new Map(getProjectRowPermutation(layout)?.itemPositions)
      positions.set(row.rowKey, position)
    }
    position++
  }
  recordProjectRowPermutation(layout, rows, sources, { positions, sameGeometry })
}

import { useAppStore } from '@/store'
import { useMemo } from 'react'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  buildOccurrencesByIdentity,
  createSidebarRowIndex,
  getSidebarLayoutRows,
  type RenderRow
} from './render-row'
import { getProjectRowPermutation } from './project-row-permutation'
import {
  composeWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from '../../../../../../shared/worktree/host-qualified-identity'
import type { WorktreeGroupBy } from '../../../../../../shared/sidebar-list/row-types'
import {
  getFolderWorkspaceRowGeometry,
  getWorktreeCardContentIndentDirect,
  getWorktreeCardSurfaceInsetDirect,
  FLUSH_CARD_CONTENT_PULLBACK,
  NEW_CARD_STYLE_STATUS_LANE_EXTRA_PULLBACK,
  FLUSH_CARD_MIN_CONTENT_INSET,
  WORKTREE_CARD_SURFACE_MARGIN,
  LINEAGE_CHILDREN_INLINE_OFFSET
} from '../rows/indentation'

export type LineageRowFrame = {
  parent: number | null
  root: number
  end: number
  left: number
  right: number
  contentIndent: number
  before: number
  after: number
  closing: number
  guides: LineageRowGuides | null
}

/** One ancestor line passing through a row; rows share their parent's tail so building is O(1). */
export type LineageRail = { readonly x: number; readonly next: LineageRail | null }

/** Tree connector x-offsets (row-relative px) that tie a nested workspace to its parent. */
export type LineageRowGuides = {
  // Ancestors whose later children sit below this row, so their line passes straight through.
  rails: LineageRail | null
  // The elbow from the immediate parent's line into this row's card.
  branch: { x: number; to: number; last: boolean } | null
  // This row's own line down to its first visible child.
  stem: number | null
}

// Why: children inset LINEAGE_CHILDREN_INLINE_OFFSET from the parent's status lane, so the lane
// center sits this far left of the child surface (w-5 new-style lane vs size-4 legacy dot).
const NEW_STYLE_GUIDE_OFFSET = 8
const LEGACY_GUIDE_OFFSET = 10
// Why: ends the elbow on the child card's left border (ml-1 margin + 1px border).
const BRANCH_END_INSET = WORKTREE_CARD_SURFACE_MARGIN + 1

export type LineageRowProjection = ReturnType<typeof buildLineageRowProjection>

const projectFrames = new WeakMap<
  readonly RenderRow[],
  { frames: LineageRowFrame[]; newCardStyle: boolean; statusLane: boolean; hasFamily: boolean }
>()

export function buildLineageRowProjection(
  rows: readonly RenderRow[],
  groupBy: WorktreeGroupBy,
  newCardStyle: boolean,
  statusLane = newCardStyle
) {
  const rowIndex = createSidebarRowIndex(rows)
  const order = groupBy === 'repo' ? getProjectRowPermutation(rows) : undefined
  const cached = order && projectFrames.get(order.original)
  const original = cached?.newCardStyle === newCardStyle ? cached : undefined
  const fixed = order?.sameGeometry && original?.statusLane === statusLane ? original : undefined
  const flatFrames = original && !original.hasFamily ? original.frames : undefined
  const frames: LineageRowFrame[] = fixed?.frames ?? flatFrames?.slice() ?? []
  const stack: number[] = []
  const isGrouped = groupBy !== 'none'
  let hasNestedLineage = false
  let hasCollapsedLineage = false
  const count = fixed || flatFrames ? rowIndex.count : rows.length
  for (let index = 0; index < count; index += 1) {
    const row = rows[index]
    rowIndex.add(row, index)
    if (fixed) {
      continue
    }
    if (flatFrames && order) {
      const slot = flatFrames[index]
      const source = flatFrames[order.originalIndex[index] ?? index]
      if (slot.left !== source.left || slot.contentIndent !== source.contentIndent) {
        frames[index] = { ...source, root: index, end: index }
      }
      continue
    }
    const isWorkspace = row.type === 'item' || row.type === 'folder-workspace'
    while (stack.length > 0) {
      const top = stack.at(-1)!
      const parentRow = rows[top]
      if (
        isWorkspace &&
        (parentRow.type === 'item' || parentRow.type === 'folder-workspace') &&
        parentRow.depth < row.depth
      ) {
        break
      }
      stack.pop()
      frames[top].end = index - 1
    }
    const parent = isWorkspace ? (stack.at(-1) ?? null) : null
    let left = 0
    let right = 0
    let contentIndent = 0
    let before = 0
    if (isWorkspace) {
      hasCollapsedLineage ||= row.lineageCollapsed === true
      if (parent !== null) {
        hasNestedLineage = true
        const ancestor = frames[parent]
        const padding = Math.max(
          FLUSH_CARD_MIN_CONTENT_INSET,
          ancestor.contentIndent -
            FLUSH_CARD_CONTENT_PULLBACK -
            (statusLane ? NEW_CARD_STYLE_STATUS_LANE_EXTRA_PULLBACK : 0)
        )
        left =
          ancestor.left +
          WORKTREE_CARD_SURFACE_MARGIN +
          1 +
          padding +
          LINEAGE_CHILDREN_INLINE_OFFSET
        right = ancestor.right + 7
        // Why: the parent card already carries pb-1.5 + 1px border below the children toggle; avoid double-counting.
        before = parent === index - 1 ? (newCardStyle ? 0 : 6) : 4
      } else if (row.type === 'folder-workspace') {
        const geometry = getFolderWorkspaceRowGeometry({
          experimentalNewWorktreeCardStyle: newCardStyle,
          isFolderBackedWorkspaceChild:
            groupBy === 'repo' && row.projectGroup.createdFrom === 'folder-scan',
          isGrouped,
          groupDepth: row.groupDepth,
          lineageDepth: row.depth
        })
        left = geometry.surfaceInset
        contentIndent = Math.max(0, geometry.cardContentIndent)
      } else {
        const surfaceInset = getWorktreeCardSurfaceInsetDirect(isGrouped, row.groupDepth)
        left = surfaceInset
        contentIndent = Math.max(
          0,
          getWorktreeCardContentIndentDirect(isGrouped, row.groupDepth, row.depth) - surfaceInset
        )
      }
    }
    frames.push({
      parent,
      root: parent === null ? index : frames[parent].root,
      end: index,
      left,
      right,
      contentIndent,
      before,
      after: 6,
      closing: 0,
      guides: null
    })
    if (isWorkspace) {
      stack.push(index)
    }
  }
  while (stack.length > 0) {
    frames[stack.pop()!].end = rows.length - 1
  }
  if (hasNestedLineage) {
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index]
      if (frame.end > index) {
        frames[frame.end].closing += 7
      }
      const next = frames[index + 1]
      frame.after = next?.root === frame.root ? 0 : 6
    }
    const guideOffset = statusLane ? NEW_STYLE_GUIDE_OFFSET : LEGACY_GUIDE_OFFSET
    const guideX = (index: number) => frames[index].left - guideOffset
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index]
      const hasChildren = frame.end > index && frames[index + 1]?.parent === index
      if (frame.parent === null && !hasChildren) {
        continue
      }
      let rails: LineageRail | null = null
      let branch: LineageRowGuides['branch'] = null
      const parent = frame.parent
      if (parent !== null) {
        branch = {
          x: guideX(index),
          to: frame.left + BRANCH_END_INSET,
          last: frame.end === frames[parent].end
        }
        // Why: this runs for every row before virtualization, so extend the parent's shared rail list
        // in O(1) instead of walking or copying ancestors; only visible rows walk it to paint.
        const parentRails = frames[parent].guides!.rails
        const grandparent = frames[parent].parent
        rails =
          grandparent !== null && frames[parent].end < frames[grandparent].end
            ? { x: guideX(parent), next: parentRails }
            : parentRails
      }
      frame.guides = {
        rails,
        branch,
        stem: hasChildren ? guideX(index + 1) : null
      }
    }
  }
  let cachedOccurrencesByIdentity: Map<string, number[]> | undefined
  let familyOccurrences: Map<string, number[]> | undefined
  const hasAnyLineageFamily = fixed?.hasFamily ?? (hasNestedLineage || hasCollapsedLineage)
  if (groupBy === 'repo' && !order) {
    projectFrames.set(rows, { frames, newCardStyle, statusLane, hasFamily: hasAnyLineageFamily })
  }
  return {
    ...rowIndex.finish(),
    frames,
    hasAnyLineageFamily,
    getFamilyCandidates() {
      return (familyOccurrences ??=
        cachedOccurrencesByIdentity ?? buildOccurrencesByIdentity(rows, frames))
    },
    get occurrencesByIdentity(): Map<string, number[]> {
      return (cachedOccurrencesByIdentity ??= buildOccurrencesByIdentity(rows))
    }
  }
}

const EMPTY_SUBTREE_RANGES: readonly { start: number; end: number }[] = []
const EMPTY_ACTIVE_FAMILY_ROOTS: ReadonlySet<number> = new Set()

export function useDraggedSubtreeRanges(
  projection: LineageRowProjection,
  identity: string | null
): readonly { start: number; end: number }[] {
  return useMemo(() => {
    if (!identity) {
      return EMPTY_SUBTREE_RANGES
    }
    const occurrences = projection.occurrencesByIdentity.get(identity)
    if (!occurrences || occurrences.length === 0) {
      return EMPTY_SUBTREE_RANGES
    }
    return occurrences.map((start) => ({
      start,
      end: projection.frames[start].end
    }))
  }, [projection, identity])
}

function hasHiddenLineageChildren(row: RenderRow): boolean {
  return (row.type === 'item' || row.type === 'folder-workspace') && row.lineageCollapsed === true
}

export function getActiveFamilyRoots(
  rows: readonly RenderRow[],
  projection: LineageRowProjection,
  activeWorktreeId: string | null,
  activeWorkspaceExecutionHostId: ExecutionHostId | null
): ReadonlySet<number> {
  if (!activeWorktreeId || !projection.hasAnyLineageFamily) {
    return EMPTY_ACTIVE_FAMILY_ROOTS
  }
  const roots = new Set<number>()
  const addRoots = (occurrences: readonly number[]) => {
    for (const index of occurrences) {
      const root = projection.frames[index].root
      // A collapsed family paints its root too: the band keeps the card's own background from
      // handing back and forth when the children are shown or hidden.
      if (projection.frames[root].end > root || hasHiddenLineageChildren(rows[root])) {
        roots.add(root)
      }
    }
  }
  const candidates = projection.getFamilyCandidates()
  if (activeWorkspaceExecutionHostId) {
    const identity = composeWorktreeHostIdentity(activeWorkspaceExecutionHostId, activeWorktreeId)
    addRoots(candidates.get(identity) ?? [])
  } else {
    for (const [identity, occurrences] of candidates) {
      if (getWorktreeIdFromHostIdentity(identity) === activeWorktreeId) {
        addRoots(occurrences)
      }
    }
  }
  return roots
}

export function useLineageRowProjection(args: {
  rows: RenderRow[]
  groupBy: WorktreeGroupBy
  newCardStyle: boolean
  activeWorktreeId: string | null
  activeWorkspaceExecutionHostId: ExecutionHostId | null
}) {
  const { groupBy, newCardStyle, activeWorktreeId, activeWorkspaceExecutionHostId } = args
  const rows = getSidebarLayoutRows(args.rows)
  const statusLane = useAppStore((s) =>
    newCardStyle ? s.worktreeCardProperties.includes('status') : false
  )
  const projection = useMemo(
    () => buildLineageRowProjection(rows, groupBy, newCardStyle, statusLane),
    [rows, groupBy, newCardStyle, statusLane]
  )
  const firstHeaderIndex = useMemo(
    () => rows.findIndex((row) => row.type === 'header' || row.type === 'host-header'),
    [rows]
  )
  const activeFamilyRoots = useMemo(
    () => getActiveFamilyRoots(rows, projection, activeWorktreeId, activeWorkspaceExecutionHostId),
    [activeWorktreeId, activeWorkspaceExecutionHostId, projection, rows]
  )
  return { projection, activeFamilyRoots, firstHeaderIndex }
}

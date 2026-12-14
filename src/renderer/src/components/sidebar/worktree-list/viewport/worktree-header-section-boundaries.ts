import {
  getRootProjectHeaderKey,
  getRootProjectHeaderOccurrenceKey
} from '../drag/root-project-header-drop'
import { estimateRenderRowSize } from './virtual-rows'
import type { RenderRow } from '../listing/render-row'
import {
  getHeaderDragRepo,
  type GroupHeaderRow
} from '../../../../../../shared/sidebar-list/row-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

type Header = Extract<RenderRow, { type: 'header' | 'host-header' }>

export function getWorktreeHeaderSections({
  rows,
  firstHeaderIndex,
  hasProjectGroups
}: {
  rows: readonly RenderRow[]
  firstHeaderIndex: number
  hasProjectGroups: boolean
}) {
  const headers: Header[] = []
  const projectHeaders: GroupHeaderRow[] = []
  const orderedHostIds: ExecutionHostId[] = []
  const headerStarts: number[] = []
  let offset = 0
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.type === 'header' || row.type === 'host-header') {
      headers.push(row)
      headerStarts.push(offset)
      if (row.type === 'host-header') {
        orderedHostIds.push(row.hostId)
      } else {
        projectHeaders.push(row)
      }
    }
    offset += estimateRenderRowSize(rows, index, firstHeaderIndex, null)
  }
  headerStarts.push(offset)
  const repoHeaderSectionEndByRepoId = new Map<string, number>()
  for (let index = 0; index < headers.length; index++) {
    const row = headers[index]
    const repoId = row.type === 'header' ? getHeaderDragRepo(row)?.id : undefined
    if (repoId) {
      repoHeaderSectionEndByRepoId.set(repoId, headerStarts[index + 1])
    }
  }
  return {
    headers,
    orderedHostIds,
    projectHeaders,
    repoHeaderSectionEndByRepoId,
    projectGroupHeaderSectionEndByGroupId: getProjectGroupHeaderSectionEndByGroupId(
      headers,
      headerStarts
    ),
    rootProjectHeaderSectionEndByKey: hasProjectGroups
      ? getRootProjectHeaderSectionEndByKey(headers, headerStarts)
      : new Map<string, number>()
  }
}

function getProjectGroupHeaderSectionEndByGroupId(
  rows: readonly Header[],
  rowStarts: readonly number[]
): Map<string, number> {
  const sectionEndByGroupId = new Map<string, number>()
  const pendingGroups: { groupId: string; depth: number }[] = []
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    const depth =
      row.type === 'host-header' || (!row.repo && !row.projectGroup)
        ? Number.NEGATIVE_INFINITY
        : (row.projectGroupDepth ?? 0)
    while (pendingGroups.length > 0) {
      const pending = pendingGroups.at(-1)
      if (!pending || pending.depth < depth) {
        break
      }
      pendingGroups.pop()
      sectionEndByGroupId.set(pending.groupId, rowStarts[index])
    }
    if (row.type === 'header' && !row.repo && !row.repeated && row.projectGroup?.id) {
      const groupId = row.projectGroup.id
      sectionEndByGroupId.set(groupId, rowStarts[rows.length])
      pendingGroups.push({ groupId, depth: row.projectGroupDepth ?? 0 })
    }
  }
  return sectionEndByGroupId
}

function getRootProjectHeaderSectionEndByKey(
  rows: readonly Header[],
  rowStarts: readonly number[]
): Map<string, number> {
  const ends = new Map<string, number>()
  let pendingKey: string | undefined
  for (const [index, row] of rows.entries()) {
    const key = row.type === 'header' ? getRootProjectHeaderKey(row) : undefined
    const closesSection =
      key || row.type === 'host-header' || (row.type === 'header' && !row.repo && !row.projectGroup)
    if (closesSection) {
      if (pendingKey) {
        ends.set(pendingKey, rowStarts[index])
      }
      pendingKey =
        key && row.type === 'header'
          ? getRootProjectHeaderOccurrenceKey(key, row.hostId)
          : undefined
    }
  }
  if (pendingKey) {
    ends.set(pendingKey, rowStarts[rows.length])
  }
  return ends
}

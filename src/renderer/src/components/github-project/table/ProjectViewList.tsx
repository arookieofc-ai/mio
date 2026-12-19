import React, { useCallback, useMemo, useState } from 'react'
import { toggleSetValue } from '../../../../../shared/collections/toggle-set-value'
import { flushSync } from 'react-dom'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { LIST_TABLE_SPAN_TRACKS_CLASS } from '@/lib/list-interaction/list-table-layout'
import ProjectRow, { ProjectGroupRow, ProjectHeaderRow, type ProjectTableSort } from './ProjectRow'
import { ProjectItemsEmptyState } from '../view/ProjectViewStates'
import {
  groupRows,
  sortRows,
  type ProjectGroup
} from '../../../../../shared/github/projects/project-group-sort'
import { getAvailableColumns, loadHiddenColumns, saveHiddenColumns } from './columns'
import {
  ACTION_COLUMN_WIDTH,
  loadColumnWidths,
  MIN_COLUMN_WIDTH,
  resolveWidth,
  saveColumnWidths
} from './column-widths'
import type {
  GitHubIssueType,
  GitHubProjectField,
  GitHubProjectFieldMutationValue,
  GitHubProjectRow,
  GitHubProjectTable
} from '../../../../../shared/github/projects/project-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

type ProjectTableEntry = { key: string; rowIndex: number } & (
  | { kind: 'group'; group: ProjectGroup; expanded: boolean }
  | { kind: 'item'; row: GitHubProjectRow }
)

const PROJECT_ARROW_STEPS: Partial<Record<string, readonly [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1]
}

function buildProjectGridLayout(
  fields: GitHubProjectField[],
  widths: Readonly<Record<string, number>>
): { gridTemplate: string; frozenOffset: string } {
  // Reserve room for scrolling fields even when the table is in a narrow split.
  const frozen = fields
    .slice(0, 2)
    .map((field, index) => `min(${resolveWidth(field, widths)}px, ${index === 0 ? 45 : 25}cqw)`)
  const rest = fields
    .slice(2)
    .map((field) => `minmax(${MIN_COLUMN_WIDTH}px, ${resolveWidth(field, widths)}fr)`)
  return {
    gridTemplate: [...frozen, ...rest, `${ACTION_COLUMN_WIDTH}px`].join(' '),
    frozenOffset: `calc(${[...frozen, `var(--spacing) * ${3 * (frozen.length + 1)}`].join(' + ')})`
  }
}

function getProjectGridCell(grid: HTMLDivElement, target: EventTarget): HTMLElement | null {
  return target instanceof Element && grid.contains(target)
    ? target.closest<HTMLElement>('[data-project-column]')
    : null
}

function focusProjectGridCell(cell: HTMLElement): void {
  cell.focus({ preventScroll: true })
  cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function canOpenProjectRow(row: GitHubProjectRow): boolean {
  return row.itemType === 'ISSUE' || row.itemType === 'PULL_REQUEST'
}

type Props = {
  table: GitHubProjectTable
  onOpenDialog?: (row: GitHubProjectRow) => void
  onEditField?: (
    row: GitHubProjectRow,
    fieldId: string,
    value: GitHubProjectFieldMutationValue | null
  ) => void
  onEditAssignees?: (row: GitHubProjectRow, add: string[], remove: string[]) => void
  onEditLabels?: (
    row: GitHubProjectRow,
    add: string[],
    remove: string[],
    labelColors?: Record<string, string>
  ) => void
  onEditIssueType?: (row: GitHubProjectRow, issueType: GitHubIssueType | null) => void
  onStartWork?: (row: GitHubProjectRow) => void
  onOpenInBrowser?: (row: GitHubProjectRow) => void
  sourceTarget: RuntimeClientTarget
}

export default function ProjectViewList({
  table,
  onOpenDialog,
  onEditField,
  onEditAssignees,
  onEditLabels,
  onEditIssueType,
  onStartWork,
  onOpenInBrowser,
  sourceTarget
}: Props): React.JSX.Element {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
  const [focusedRowKey, setFocusedRowKey] = useState<string>()
  // Keep header sorting local; null restores the view’s saved GitHub sort order.
  const [sortOverride, setSortOverride] = useState<ProjectTableSort | null>(null)

  // Include the project id so colliding view ids cannot share hidden-column preferences.
  const scopeKey = `${table.project.id}:${table.selectedView.id}`
  const availableFields = useMemo(
    () => getAvailableColumns(table.selectedView),
    [table.selectedView]
  )
  // Load by scope before paint so switching views cannot briefly show prior column preferences.
  const persistedHidden = useMemo(() => loadHiddenColumns(scopeKey), [scopeKey])
  const [hiddenByScope, setHiddenByScope] = useState<
    Readonly<Record<string, ReadonlySet<string> | undefined>>
  >({})
  const hidden = hiddenByScope[scopeKey] ?? persistedHidden
  const fields = useMemo(
    () => availableFields.filter((field) => field.dataType === 'TITLE' || !hidden.has(field.id)),
    [availableFields, hidden]
  )

  const persistedWidths = useMemo(() => loadColumnWidths(scopeKey), [scopeKey])
  const [widthsByScope, setWidthsByScope] = useState<
    Readonly<Record<string, Readonly<Record<string, number>> | undefined>>
  >({})
  const widths = widthsByScope[scopeKey] ?? persistedWidths

  const setColumnPair = useCallback(
    (fieldId: string, width: number, nextFieldId: string, nextWidth: number): void => {
      setWidthsByScope((prev) => {
        const currentWidths = prev[scopeKey] ?? persistedWidths
        const updated = {
          ...currentWidths,
          [fieldId]: Math.max(MIN_COLUMN_WIDTH, Math.round(width)),
          [nextFieldId]: Math.max(MIN_COLUMN_WIDTH, Math.round(nextWidth))
        }
        saveColumnWidths(scopeKey, updated)
        return { ...prev, [scopeKey]: updated }
      })
    },
    [persistedWidths, scopeKey]
  )

  const { gridTemplate, frozenOffset } = useMemo(
    () => buildProjectGridLayout(fields, widths),
    [fields, widths]
  )
  const gridStyle: React.CSSProperties &
    Record<'--project-scroll-left' | '--project-frozen-width', string> = {
    '--project-scroll-left': '0px',
    '--project-frozen-width': frozenOffset
  }

  const handleListScroll = useCallback((event: React.UIEvent<HTMLDivElement>): void => {
    // Update the frozen-column offset without rerendering every project row on scroll.
    event.currentTarget.style.setProperty(
      '--project-scroll-left',
      `${event.currentTarget.scrollLeft}px`
    )
  }, [])

  const toggleColumn = (fieldId: string): void => {
    setHiddenByScope((prev) => {
      const next = new Set(prev[scopeKey] ?? persistedHidden)
      if (next.has(fieldId)) {
        next.delete(fieldId)
      } else {
        next.add(fieldId)
      }
      saveHiddenColumns(scopeKey, next)
      return { ...prev, [scopeKey]: next }
    })
  }

  const effectiveTable = useMemo<GitHubProjectTable>(() => {
    if (!sortOverride) {
      return table
    }
    const field = fields.find((f) => f.id === sortOverride.fieldId)
    if (!field) {
      return table
    }
    return {
      ...table,
      selectedView: {
        ...table.selectedView,
        sortByFields: [{ field, direction: sortOverride.direction }]
      }
    }
  }, [table, fields, sortOverride])

  const groups = useMemo(() => {
    // Sort before grouping because groupRows preserves input order within each bucket.
    const sorted = sortRows(effectiveTable, effectiveTable.rows)
    return groupRows(effectiveTable, sorted)
  }, [effectiveTable])
  const groupField = table.selectedView.groupByFields[0]
  const entries = useMemo(() => {
    const result: ProjectTableEntry[] = []
    for (const group of groups) {
      const expanded = !collapsed.has(group.key)
      if (groupField) {
        result.push({
          key: `group:${group.key}`,
          rowIndex: result.length + 2,
          kind: 'group',
          group,
          expanded
        })
      }
      if (expanded) {
        for (const row of group.rows) {
          result.push({ key: `item:${row.id}`, rowIndex: result.length + 2, kind: 'item', row })
        }
      }
    }
    return result
  }, [collapsed, groupField, groups])

  const toggleGroup = (key: string): void => {
    setCollapsed((prev) => {
      return toggleSetValue(prev, key)
    })
  }

  const handleSortClick = (fieldId: string): void => {
    setSortOverride((prev) => {
      if (!prev || prev.fieldId !== fieldId) {
        return { fieldId, direction: 'ASC' }
      }
      if (prev.direction === 'ASC') {
        return { fieldId, direction: 'DESC' }
      }
      return null
    })
  }

  if (table.rows.length === 0) {
    return <ProjectItemsEmptyState filter={table.selectedView.filter} />
  }

  const primarySort = effectiveTable.selectedView.sortByFields[0]
  const activeSort = primarySort
    ? { fieldId: primarySort.field.id, direction: primarySort.direction }
    : null

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const grid = event.currentTarget
    const cell = getProjectGridCell(grid, event.target)
    const rowElement = cell?.closest('[aria-rowindex]')
    if (!cell || !rowElement || event.nativeEvent.isComposing) {
      return
    }
    if (isEditableTarget(event.target)) {
      if (event.defaultPrevented && (event.key === 'Enter' || event.key === 'Escape')) {
        requestAnimationFrame(() => {
          // Inline editors can remove or blur the active input when they close.
          if (cell.isConnected && document.activeElement === document.body) {
            cell.focus({ preventScroll: true })
          }
        })
      }
      return
    }
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return
    }

    const rowIndex = Number(rowElement.getAttribute('aria-rowindex'))
    const columnIndex = Number(cell.dataset.projectColumn)
    const entry = entries[rowIndex - 2]
    const step = PROJECT_ARROW_STEPS[event.key]
    if (step) {
      event.preventDefault()
      const nextRow = rowIndex + step[0]
      const nextEntry = entries[nextRow - 2]
      const nextColumn = nextEntry?.kind === 'group' ? 0 : columnIndex + step[1]
      if (
        nextRow < 1 ||
        nextRow > entries.length + 1 ||
        nextColumn < 0 ||
        nextColumn > fields.length
      ) {
        return
      }
      const selector = `[aria-rowindex="${nextRow}"] [data-project-column="${nextColumn}"]`
      if (nextEntry && !grid.querySelector(selector)) {
        // Pin a windowed row before moving DOM focus into it.
        flushSync(() => setFocusedRowKey(nextEntry.key))
      }
      const destination = grid.querySelector<HTMLElement>(selector)
      if (destination) {
        focusProjectGridCell(destination)
      }
      return
    }
    if (
      event.key === ' ' &&
      columnIndex < fields.length &&
      entry?.kind === 'item' &&
      onOpenDialog &&
      canOpenProjectRow(entry.row)
    ) {
      event.preventDefault()
      if (!event.repeat) {
        onOpenDialog(entry.row)
      }
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target === cell) {
      const control = cell.querySelector<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), a[href]'
      )
      if (control) {
        event.preventDefault()
        control.focus({ preventScroll: true })
        if (!(control instanceof HTMLInputElement)) {
          control.click()
        }
      }
    }
  }

  return (
    <div
      ref={setScrollElement}
      role="grid"
      aria-label={`${table.project.title} · ${table.selectedView.name}`}
      aria-rowcount={entries.length + 1}
      aria-colcount={fields.length + 1}
      className="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-auto scrollbar-sleek scroll-pt-10"
      style={gridStyle}
      onScroll={handleListScroll}
      onKeyDown={handleGridKeyDown}
      onFocus={(event) => {
        const cell = getProjectGridCell(event.currentTarget, event.target)
        const rowIndex = cell?.closest('[aria-rowindex]')?.getAttribute('aria-rowindex')
        if (rowIndex) {
          setFocusedRowKey(entries[Number(rowIndex) - 2]?.key)
        }
      }}
    >
      {/* Why: one shared width keeps header, group bands and rows aligned across the scrolled width. */}
      <div className={LIST_TABLE_SPAN_TRACKS_CLASS}>
        <ProjectHeaderRow
          fields={fields}
          availableFields={availableFields}
          hidden={hidden}
          onToggleColumn={toggleColumn}
          activeSort={activeSort}
          onSortClick={handleSortClick}
          widths={widths}
          gridTemplate={gridTemplate}
          onResizeColumn={setColumnPair}
        />
        <div role="rowgroup" className="shrink-0">
          <VirtualizedList
            rows={entries}
            getRowKey={(entry) => entry.key}
            scrollElement={scrollElement}
            estimateRowHeightPx={40}
            activeRowKey={focusedRowKey}
            renderRow={(entry) => {
              if (entry.kind === 'group') {
                return (
                  <ProjectGroupRow
                    key={entry.key}
                    rowIndex={entry.rowIndex}
                    columnCount={fields.length + 1}
                    group={entry.group}
                    groupFieldName={groupField?.name ?? ''}
                    expanded={entry.expanded}
                    onToggle={() => toggleGroup(entry.group.key)}
                  />
                )
              }
              const { row } = entry
              return (
                <ProjectRow
                  key={entry.key}
                  row={row}
                  rowIndex={entry.rowIndex}
                  fields={fields}
                  gridTemplate={gridTemplate}
                  widths={widths}
                  onResizeColumn={setColumnPair}
                  editable
                  onOpenDialog={
                    onOpenDialog && canOpenProjectRow(row) ? () => onOpenDialog(row) : undefined
                  }
                  onEditField={(fieldId, value) => onEditField?.(row, fieldId, value)}
                  onEditAssignees={(add, remove) => onEditAssignees?.(row, add, remove)}
                  onEditLabels={(add, remove, colors) => onEditLabels?.(row, add, remove, colors)}
                  onEditIssueType={(issueType) => onEditIssueType?.(row, issueType)}
                  onStartWork={onStartWork ? () => onStartWork(row) : undefined}
                  onOpenInBrowser={onOpenInBrowser ? () => onOpenInBrowser(row) : undefined}
                  sourceHost={table.project.host}
                  sourceTarget={sourceTarget}
                />
              )
            }}
          />
        </div>
      </div>
    </div>
  )
}

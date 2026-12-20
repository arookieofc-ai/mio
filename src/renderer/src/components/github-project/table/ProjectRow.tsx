import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import React from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, ExternalLink, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import ColumnResizeHandle from './ColumnResizeHandle'
import { resolveWidth } from './column-widths'
import ProjectCell from '../cells/ProjectCell'
import ProjectGroupHeader from '../ProjectGroupHeader'
import type {
  GitHubIssueType,
  GitHubProjectField,
  GitHubProjectFieldMutationValue,
  GitHubProjectSortDirection,
  GitHubProjectRow as GitHubProjectRowType
} from '../../../../../shared/github/projects/project-types'
import { useTranslate } from '@/i18n/use-translate'

const PROJECT_FROZEN_COLUMN_SURFACE_CLASS =
  '[background:color-mix(in_srgb,var(--muted)_50%,var(--background))]'
const PROJECT_FROZEN_COLUMN_HOVER_SURFACE_CLASS =
  'group-hover/project-row:[background:color-mix(in_srgb,var(--accent)_60%,var(--background))]'

const PROJECT_FROZEN_COLUMN_HEADER_SURFACE_CLASS =
  '[background:color-mix(in_srgb,var(--background)_95%,var(--muted))]'

export type ProjectTableSort = { fieldId: string; direction: GitHubProjectSortDirection }

type Props = {
  row: GitHubProjectRowType
  rowIndex: number
  fields: GitHubProjectField[]
  gridTemplate: string
  widths: Readonly<Record<string, number>>
  onResizeColumn: (fieldId: string, width: number, nextFieldId: string, nextWidth: number) => void
  editable: boolean
  onOpenDialog?: () => void
  onEditField?: (fieldId: string, value: GitHubProjectFieldMutationValue | null) => void
  onEditAssignees?: (add: string[], remove: string[]) => void
  onEditLabels?: (add: string[], remove: string[], labelColors?: Record<string, string>) => void
  onEditIssueType?: (issueType: GitHubIssueType | null) => void
  onStartWork?: () => void
  onOpenInBrowser?: () => void
  sourceHost?: string
  sourceTarget: RuntimeClientTarget
}

export default function ProjectRow({
  row,
  rowIndex,
  fields,
  gridTemplate,
  widths,
  onResizeColumn,
  editable,
  onOpenDialog,
  onEditField,
  onEditAssignees,
  onEditLabels,
  onEditIssueType,
  onStartWork,
  onOpenInBrowser,
  sourceHost,
  sourceTarget
}: Props): React.JSX.Element {
  const t = useTranslate()
  const disabled = row.itemType === 'REDACTED'
  // Drafts lack a navigable URL/number; expose their body on hover without fetching GitHub details.
  const draftBody =
    row.itemType === 'DRAFT_ISSUE' && row.content.body && row.content.body.trim().length > 0
      ? row.content.body
      : null
  const rowInner = (
    <div
      role="row"
      aria-rowindex={rowIndex}
      aria-keyshortcuts={onOpenDialog ? 'Space' : undefined}
      className={cn(
        'group group/project-row grid min-h-10 items-stretch gap-3 border-b border-border/30 px-3 hover:bg-accent/60',
        disabled && 'opacity-60'
      )}
      style={{ gridTemplateColumns: gridTemplate }}
    >
      {fields.map((f, idx) => {
        const next = fields[idx + 1]
        const frozen = idx < 2
        return (
          <div
            key={f.id}
            role={f.dataType === 'TITLE' ? 'rowheader' : 'gridcell'}
            data-project-column={idx}
            tabIndex={-1}
            className={cn(
              'flex min-w-0 items-stretch overflow-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset',
              !frozen && 'relative scroll-ml-(--project-frozen-width)',
              frozen &&
                cn(
                  'relative z-10 before:absolute before:-left-3 before:top-0 before:bottom-0 before:w-3 before:bg-inherit',
                  PROJECT_FROZEN_COLUMN_SURFACE_CLASS,
                  PROJECT_FROZEN_COLUMN_HOVER_SURFACE_CLASS
                ),
              idx === 1 && 'border-r border-border/40'
            )}
            style={
              frozen ? { transform: 'translateX(var(--project-scroll-left, 0px))' } : undefined
            }
          >
            <div className="flex min-w-0 flex-1 items-stretch overflow-hidden">
              <ProjectCell
                row={row}
                field={f}
                editable={editable}
                onEditField={onEditField}
                onEditAssignees={onEditAssignees}
                onEditLabels={onEditLabels}
                onEditIssueType={onEditIssueType}
                onOpenDialog={f.dataType === 'TITLE' ? onOpenDialog : undefined}
                sourceHost={sourceHost}
                sourceTarget={sourceTarget}
              />
            </div>
            {next ? (
              <ColumnResizeHandle
                fieldId={f.id}
                nextFieldId={next.id}
                currentWidth={resolveWidth(f, widths)}
                nextWidth={resolveWidth(next, widths)}
                onResize={onResizeColumn}
              />
            ) : null}
          </div>
        )
      })}
      <div
        role="gridcell"
        data-project-column={fields.length}
        tabIndex={-1}
        className="flex items-center justify-end gap-1 scroll-ml-(--project-frozen-width) transition-opacity group-hover:opacity-100 focus-within:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset can-hover:opacity-0"
      >
        {row.content.url && onOpenInBrowser ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                onClick={onOpenInBrowser}
                aria-label={t(
                  'auto.components.github.project.ProjectRow.e12be8b4d4',
                  'Open in GitHub'
                )}
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t('auto.components.github.project.ProjectRow.e12be8b4d4', 'Open in GitHub')}
            </TooltipContent>
          </Tooltip>
        ) : null}
        {!disabled &&
        row.itemType !== 'DRAFT_ISSUE' &&
        row.content.number != null &&
        onStartWork ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                onClick={onStartWork}
                aria-label={t('auto.components.github.project.ProjectRow.75b5d816e3', 'Start work')}
              >
                <Play className="size-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t('auto.components.github.project.ProjectRow.75b5d816e3', 'Start work')}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </div>
  )

  if (draftBody) {
    return (
      <HoverCard openDelay={150}>
        <HoverCardTrigger asChild>{rowInner}</HoverCardTrigger>
        <HoverCardContent
          align="start"
          sideOffset={4}
          variant="commit-details"
          className="max-h-80 w-96"
        >
          {draftBody}
        </HoverCardContent>
      </HoverCard>
    )
  }
  return rowInner
}

export function ProjectGroupRow({
  rowIndex,
  columnCount,
  expanded,
  ...props
}: React.ComponentProps<typeof ProjectGroupHeader> & {
  rowIndex: number
  columnCount: number
}): React.JSX.Element {
  return (
    <div role="row" aria-rowindex={rowIndex} aria-expanded={expanded}>
      <div
        role="gridcell"
        aria-colspan={columnCount}
        data-project-column={0}
        tabIndex={-1}
        className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ProjectGroupHeader {...props} expanded={expanded} />
      </div>
    </div>
  )
}

export function ProjectHeaderRow({
  fields,
  availableFields,
  hidden,
  onToggleColumn,
  activeSort,
  onSortClick,
  widths,
  gridTemplate,
  onResizeColumn
}: {
  fields: GitHubProjectField[]
  availableFields: GitHubProjectField[]
  hidden: ReadonlySet<string>
  onToggleColumn: (fieldId: string) => void
  activeSort: ProjectTableSort | null
  onSortClick: (fieldId: string) => void
  widths: Readonly<Record<string, number>>
  gridTemplate: string
  onResizeColumn: (fieldId: string, width: number, nextFieldId: string, nextWidth: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="row"
      aria-rowindex={1}
      className="sticky top-0 z-10 grid h-10 shrink-0 items-center gap-3 border-b border-border/60 bg-background/95 px-3 text-2xs font-medium uppercase tracking-wide text-muted-foreground backdrop-blur"
      style={{ gridTemplateColumns: gridTemplate }}
    >
      {fields.map((f, idx) => {
        const isActive = activeSort?.fieldId === f.id
        const Icon = isActive ? (activeSort.direction === 'ASC' ? ArrowUp : ArrowDown) : ArrowUpDown
        // Resize only between fields; the trailing fixed action column cannot supply width.
        const next = fields[idx + 1]
        const frozen = idx < 2
        return (
          <div
            key={f.id}
            role="columnheader"
            aria-label={f.name}
            aria-sort={
              isActive ? (activeSort.direction === 'ASC' ? 'ascending' : 'descending') : undefined
            }
            data-project-column={idx}
            tabIndex={-1}
            className={cn(
              'group/project-column flex min-w-0 items-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              !frozen && 'relative scroll-ml-(--project-frozen-width)',
              frozen &&
                cn(
                  'relative z-20 backdrop-blur before:absolute before:-left-3 before:top-0 before:bottom-0 before:w-3 before:bg-inherit',
                  PROJECT_FROZEN_COLUMN_HEADER_SURFACE_CLASS
                ),
              idx === 1 && 'border-r border-border/50'
            )}
            style={
              frozen ? { transform: 'translateX(var(--project-scroll-left, 0px))' } : undefined
            }
          >
            <button
              type="button"
              onClick={() => onSortClick(f.id)}
              className={cn(
                'group flex min-w-0 flex-1 items-center gap-1 truncate text-left uppercase tracking-wide hover:text-foreground',
                isActive && 'text-foreground'
              )}
              aria-label={t(
                'auto.components.github.project.ProjectViewList.eddfc7a794',
                'Sort by {{value0}}',
                { value0: f.name }
              )}
            >
              <span className="truncate">{f.name}</span>
              <Icon
                className={cn(
                  'size-3 shrink-0 transition-opacity',
                  isActive
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-60 group-focus-within/project-column:opacity-60'
                )}
                aria-hidden="true"
              />
            </button>
            {next ? (
              <ColumnResizeHandle
                fieldId={f.id}
                nextFieldId={next.id}
                currentWidth={resolveWidth(f, widths)}
                nextWidth={resolveWidth(next, widths)}
                onResize={onResizeColumn}
              />
            ) : null}
          </div>
        )
      })}
      <div
        role="columnheader"
        data-project-column={fields.length}
        tabIndex={-1}
        className="flex items-center justify-end scroll-ml-(--project-frozen-width) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t(
                'auto.components.github.project.ProjectViewList.f949f5b2b7',
                'Configure columns'
              )}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Columns3 className="size-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56">
            <div className="p-1">
              <div className="px-2 py-1 text-3xs uppercase tracking-wide text-muted-foreground">
                {t('auto.components.github.project.ProjectViewList.989f81dc2a', 'Columns')}
              </div>
              {availableFields.map((f) => {
                // Keep TITLE visible because it supplies the row’s identity and open action.
                const locked = f.dataType === 'TITLE'
                const visible = locked || !hidden.has(f.id)
                return (
                  <label
                    key={f.id}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted/50',
                      locked && 'cursor-not-allowed opacity-60'
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={locked}
                      onChange={() => onToggleColumn(f.id)}
                      className="size-3.5"
                    />
                    <span className="truncate">{f.name}</span>
                  </label>
                )
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}

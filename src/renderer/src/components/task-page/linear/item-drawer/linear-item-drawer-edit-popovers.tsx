import { Gauge, Tag, UserRound } from 'lucide-react'
import { translateUnassignedLabel } from '@/i18n/unassigned-label'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  getLinearStateMarkerStyle,
  getLinearStatePillStyle
} from '@/components/task-page/linear/issues/linear-state-pill-style'
import { LinearPriorityIcon } from '@/components/task-page/linear/issues/linear-priority-icon'
import { getLinearPriorityLabel } from '@/components/task-page/task-page-localized-options'
import type { Translate } from '@/i18n/use-translate'
import {
  LINEAR_EDIT_CHIP_CLASS,
  LinearEditChipAdornment,
  formatLinearEstimateLabel
} from '@/components/task-page/linear/item-drawer/linear-item-drawer-edit-controls'
import type { LinearIssueEditController } from '@/components/task-page/linear/item-drawer/linear-item-drawer-edit-controller'
import {
  LinearAssigneeEditMenu,
  LinearEstimateEditMenu,
  LinearLabelsEditMenu,
  LinearPriorityEditMenu,
  LinearStateEditMenu
} from '@/components/task-page/linear/item-drawer/linear-item-drawer-edit-menus'

const propertyRowClass =
  'flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground transition hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-80'
const propertyIconClass = 'size-4 shrink-0 text-muted-foreground'

export function makeLinearIssueEditPopovers(
  controller: LinearIssueEditController,
  t: Translate,
  layout: 'chips' | 'properties'
) {
  const {
    statePending,
    states,
    localState,
    priorityPending,
    localPriority,
    estimatePopoverOpen,
    handleEstimatePopoverOpenChange,
    estimatePending,
    localEstimate,
    assigneePending,
    members,
    localAssignee,
    labelPopoverOpen,
    setLabelPopoverOpen,
    labelsPending,
    localLabels,
    labelSummary,
    labels
  } = controller

  const properties = layout === 'properties'
  const buttonClass = properties ? propertyRowClass : LINEAR_EDIT_CHIP_CLASS
  const labelClass = properties ? 'min-w-0 flex-1 truncate' : 'truncate'
  return {
    state: () => (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={statePending}
            className={buttonClass}
            {...(properties ? {} : { style: getLinearStatePillStyle(localState.color) })}
            aria-busy={statePending || states.loading}
          >
            <span
              className={
                properties
                  ? 'inline-block size-2.5 shrink-0 rounded-full'
                  : 'inline-block size-2 shrink-0 rounded-full'
              }
              style={getLinearStateMarkerStyle(localState.color)}
            />
            <span className={labelClass}>{localState.name}</span>
            <LinearEditChipAdornment loading={states.loading} pending={statePending} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="popover-scroll-content scrollbar-sleek w-48 p-1" align="start">
          <LinearStateEditMenu controller={controller} t={t} />
        </PopoverContent>
      </Popover>
    ),
    priority: () => (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={priorityPending}
            className={buttonClass}
            aria-busy={priorityPending}
          >
            <LinearPriorityIcon priority={localPriority} />
            <span className={labelClass}>{getLinearPriorityLabel(localPriority)}</span>
            <LinearEditChipAdornment pending={priorityPending} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-36 p-1" align="start">
          <LinearPriorityEditMenu controller={controller} t={t} />
        </PopoverContent>
      </Popover>
    ),
    estimate: () => (
      <Popover open={estimatePopoverOpen} onOpenChange={handleEstimatePopoverOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={estimatePending}
            className={buttonClass}
            aria-busy={estimatePending}
          >
            {properties && <Gauge className={propertyIconClass} />}
            <span className={labelClass}>{formatLinearEstimateLabel(localEstimate, t)}</span>
            <LinearEditChipAdornment pending={estimatePending} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-3" align="start">
          <LinearEstimateEditMenu controller={controller} t={t} />
        </PopoverContent>
      </Popover>
    ),
    assignee: () => (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={assigneePending}
            className={buttonClass}
            aria-busy={assigneePending || members.loading}
          >
            {properties ? (
              localAssignee?.avatarUrl ? (
                <img
                  src={localAssignee.avatarUrl}
                  alt=""
                  className="size-4 shrink-0 rounded-full"
                />
              ) : (
                <UserRound className={propertyIconClass} />
              )
            ) : null}
            <span className={labelClass}>
              {localAssignee
                ? localAssignee.displayName
                : properties
                  ? translateUnassignedLabel()
                  : t('auto.components.LinearItemDrawer.d71cd3003e', '+ Assignee')}
            </span>
            <LinearEditChipAdornment loading={members.loading} pending={assigneePending} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="popover-scroll-content scrollbar-sleek w-48 p-1" align="start">
          <LinearAssigneeEditMenu controller={controller} t={t} />
        </PopoverContent>
      </Popover>
    ),
    labels: () => (
      <Popover open={labelPopoverOpen} onOpenChange={setLabelPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={labelsPending}
            className={buttonClass}
            aria-label={
              localLabels.length
                ? t('auto.components.LinearItemDrawer.7f7b89b631', 'Labels: {{value0}}', {
                    value0: localLabels.join(', ')
                  })
                : t('auto.components.LinearItemDrawer.23886c7eec', 'Add label')
            }
            aria-busy={labelsPending || labels.loading}
          >
            {properties && <Tag className={propertyIconClass} />}
            <span className={labelClass}>
              {!properties || localLabels.length
                ? labelSummary
                : t('auto.components.LinearItemDrawer.23886c7eec', 'Add label')}
            </span>
            <LinearEditChipAdornment loading={labels.loading} pending={labelsPending} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="popover-scroll-content scrollbar-sleek w-52 p-1" align="start">
          <LinearLabelsEditMenu controller={controller} t={t} />
        </PopoverContent>
      </Popover>
    )
  }
}

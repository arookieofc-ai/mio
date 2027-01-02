import { Gauge, Tag, UserRound } from 'lucide-react'
import { translateUnassignedLabel } from '@/i18n/unassigned-label'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getLinearStateMarkerStyle } from '@/components/task-page/linear/issues/linear-state-pill-style'
import { LinearPriorityIcon } from '@/components/task-page/linear/issues/linear-priority-icon'
import { getLinearPriorityLabel } from '@/components/task-page/task-page-localized-options'
import type { Translate } from '@/i18n/use-translate'
import {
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
const propertyLabelClass = 'min-w-0 flex-1 truncate'

export function makeLinearIssueEditPopovers(controller: LinearIssueEditController, t: Translate) {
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

  return {
    state: () => (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={statePending}
            className={propertyRowClass}
            aria-busy={statePending || states.loading}
          >
            <span
              className="inline-block size-2.5 shrink-0 rounded-full"
              style={getLinearStateMarkerStyle(localState.color)}
            />
            <span className={propertyLabelClass}>{localState.name}</span>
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
            className={propertyRowClass}
            aria-busy={priorityPending}
          >
            <LinearPriorityIcon priority={localPriority} />
            <span className={propertyLabelClass}>{getLinearPriorityLabel(localPriority)}</span>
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
            className={propertyRowClass}
            aria-busy={estimatePending}
          >
            <Gauge className={propertyIconClass} />
            <span className={propertyLabelClass}>
              {formatLinearEstimateLabel(localEstimate, t)}
            </span>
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
            className={propertyRowClass}
            aria-busy={assigneePending || members.loading}
          >
            {localAssignee?.avatarUrl ? (
              <img src={localAssignee.avatarUrl} alt="" className="size-4 shrink-0 rounded-full" />
            ) : (
              <UserRound className={propertyIconClass} />
            )}
            <span className={propertyLabelClass}>
              {localAssignee ? localAssignee.displayName : translateUnassignedLabel()}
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
            className={propertyRowClass}
            aria-label={
              localLabels.length
                ? t('auto.components.LinearItemDrawer.7f7b89b631', 'Labels: {{value0}}', {
                    value0: localLabels.join(', ')
                  })
                : t('auto.components.LinearItemDrawer.23886c7eec', 'Add label')
            }
            aria-busy={labelsPending || labels.loading}
          >
            <Tag className={propertyIconClass} />
            <span className={propertyLabelClass}>
              {localLabels.length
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

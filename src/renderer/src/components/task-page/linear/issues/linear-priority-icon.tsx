import React from 'react'

import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getLinearPriorityLabel } from '@/components/task-page/task-page-localized-options'
import { TextTooltip } from '@/components/ui/tooltip'

// Use Linear’s brand priority fills instead of generic Mio state colors.
const LINEAR_PRIORITY_URGENT_FILL = 'lch(66 80 48)'
const LINEAR_PRIORITY_BAR_FILL = 'lch(39.576 1.25 282)'

function getLinearPriorityBarCount(priority: number): number {
  if (priority === 2) {
    return 3
  }
  if (priority === 3) {
    return 2
  }
  if (priority === 4) {
    return 1
  }
  return 0
}

function priorityDescription(t: Translate, label: string): string {
  return t('auto.components.linear.priority.icon.priorityValue', 'Priority: {{label}}', { label })
}

export function getLinearPriorityIconLabel(priority: number): string {
  return getLinearPriorityLabel(priority)
}

export function LinearPriorityIcon({
  priority,
  className,
  label = getLinearPriorityIconLabel(priority)
}: {
  priority: number
  className?: string
  label?: string
}): React.JSX.Element {
  const t = useTranslate()
  if (priority === 1) {
    return (
      <TextTooltip text={label}>
        <span
          className={cn(
            'inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-[10px] font-semibold leading-none text-white',
            className
          )}
          style={{ backgroundColor: LINEAR_PRIORITY_URGENT_FILL }}
        >
          <span aria-hidden="true">!</span>
          <span className="sr-only">{priorityDescription(t, label)}</span>
        </span>
      </TextTooltip>
    )
  }

  if (priority === 0) {
    return (
      <TextTooltip text={label}>
        <span className={cn('inline-flex size-4 shrink-0 items-center justify-center', className)}>
          <span
            aria-hidden="true"
            className="size-3 rounded-full border border-muted-foreground/55"
          />
          <span className="sr-only">{priorityDescription(t, label)}</span>
        </span>
      </TextTooltip>
    )
  }

  const activeBars = getLinearPriorityBarCount(priority)
  return (
    <TextTooltip text={label}>
      <span
        className={cn(
          'linear-priority-bars inline-flex size-4 shrink-0 items-center justify-center',
          className
        )}
      >
        <svg aria-hidden="true" className="size-full" viewBox="0 0 16 16" fill="none">
          {[1, 2, 3].map((bar) => {
            const height = bar === 1 ? 5 : bar === 2 ? 8 : 11
            const x = bar === 1 ? 2.25 : bar === 2 ? 6.5 : 10.75
            return (
              <rect
                key={bar}
                x={x}
                y={16 - height}
                width="3.25"
                height={height}
                rx="1"
                fill={
                  bar <= activeBars
                    ? LINEAR_PRIORITY_BAR_FILL
                    : 'var(--linear-priority-bar-inactive-fill)'
                }
              />
            )
          })}
        </svg>
        <span className="sr-only">{priorityDescription(t, label)}</span>
      </span>
    </TextTooltip>
  )
}

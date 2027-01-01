import React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { ProjectOptionDetail } from '../project-selection/ProjectComboboxRow'
import { TextTooltip } from '@/components/ui/tooltip'

/** Match the project picker with details below each target name. */
export function RunTargetRow(props: {
  icon: React.ReactNode
  label: string
  detail: string
  description?: string
  armed: boolean
  current: boolean
  optionId: string | undefined
  /** Not-ready hosts are dormant, not errors — quiet them without disabling. */
  dimmed?: boolean
  disabled?: boolean
  keyboardFocusable?: boolean
  /** Opens a nested list, so it gets a trailing chevron. */
  submenu?: boolean
  /** Two-line card: label over description, for rows that need explaining. */
  stacked?: boolean
  onArm: () => void
  onCommit: () => void
  trailing?: React.ReactNode
}): React.JSX.Element {
  const {
    detail,
    armed,
    current,
    dimmed = false,
    disabled = false,
    keyboardFocusable = false,
    submenu = false,
    stacked = true,
    onCommit
  } = props
  return (
    <TextTooltip text={props.description}>
      <div
        role="option"
        id={props.optionId}
        aria-selected={armed}
        aria-disabled={disabled || undefined}
        aria-description={props.description}
        tabIndex={keyboardFocusable ? -1 : undefined}
        // option supports aria-haspopup but not aria-expanded.
        aria-haspopup={submenu ? 'menu' : undefined}
        data-armed={armed || undefined}
        data-current={current ? 'true' : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={props.onArm}
        onFocus={keyboardFocusable ? props.onArm : undefined}
        onKeyDown={
          keyboardFocusable
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  event.stopPropagation()
                  onCommit()
                }
              }
            : undefined
        }
        onClick={onCommit}
        className={cn(
          'flex cursor-default gap-2 rounded-sm px-2 text-sm',
          stacked ? 'items-center py-1.5' : 'h-8 items-baseline',
          armed && 'bg-accent text-accent-foreground',
          current && !armed && 'bg-accent/60'
        )}
      >
        <span
          className={cn(
            'flex w-4 shrink-0 items-center justify-center',
            stacked ? 'h-5' : 'h-8',
            stacked && detail && 'self-start',
            dimmed && 'opacity-60'
          )}
        >
          {props.icon}
        </span>
        {stacked ? (
          <span className={cn('flex min-w-0 flex-1 flex-col', dimmed && 'opacity-60')}>
            <span className={cn('truncate', current && 'font-medium')}>{props.label}</span>
            {detail ? (
              <ProjectOptionDetail detail={detail} className="text-xs text-muted-foreground" />
            ) : null}
          </span>
        ) : (
          <>
            <span
              className={cn(
                'max-w-[50%] shrink truncate',
                current && 'font-medium',
                dimmed && 'opacity-60'
              )}
            >
              {props.label}
            </span>
            <ProjectOptionDetail
              detail={detail}
              className={cn(
                'ml-auto min-w-0 flex-1 shrink-[999] justify-end pl-2 text-right text-xs text-muted-foreground',
                dimmed && 'opacity-60'
              )}
            />
          </>
        )}
        {props.trailing}
        {submenu ? (
          <span
            className={cn('flex shrink-0 items-center pl-1.5', stacked ? 'self-center' : 'h-8')}
          >
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </span>
        ) : null}
      </div>
    </TextTooltip>
  )
}

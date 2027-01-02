import type { ReactNode } from 'react'
import { StepBadge, type StepState } from '../setup-guide/SetupStepBadge'
import { cn } from '@/lib/class-names'

type TaskSourceStepRowProps = {
  index: number
  state: StepState
  title: string
  description: string
  action?: ReactNode
  children?: ReactNode
  className?: string
}

export function TaskSourceStepRow(props: TaskSourceStepRowProps): React.JSX.Element {
  return (
    <li className={cn('py-3', props.className)}>
      <div className="flex items-start gap-3">
        <StepBadge index={props.index} state={props.state} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-foreground">{props.title}</p>
              <p className="text-xs text-muted-foreground">{props.description}</p>
            </div>
            {props.action ? <div className="shrink-0">{props.action}</div> : null}
          </div>
          {props.children}
        </div>
      </div>
    </li>
  )
}

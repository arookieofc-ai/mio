import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import type { NativeChatBackgroundTaskBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatBackgroundTaskRun } from '../../../../../../shared/native-chat/transcript/turns/native-chat-background-task-run'
import { sayBackgroundTaskTranslated } from './background-task-words-text'
import { KIND_ICONS } from './background-task-kind-icons'
import { TextTooltip } from '@/components/ui/tooltip'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'

export function NativeChatBackgroundTaskRun({
  block
}: {
  block: NativeChatBackgroundTaskBlock
}): React.JSX.Element {
  const t = useTranslate()
  // The sayer reads translate(); key the row on `t` so its words follow the UI language.
  const row = recomputeOn([t], () =>
    nativeChatBackgroundTaskRun(block, sayBackgroundTaskTranslated)
  )
  const Icon = KIND_ICONS[row.kind]
  const { open, setOpen } = useNativeChatDisclosure(`background-task:${block.taskId}`, false)
  const canExpand =
    row.kind === 'command' &&
    (row.dotState === 'done' || row.dotState === 'idle') &&
    (row.sentence !== null || row.output !== null)
  const header = (
    <>
      <Icon aria-hidden="true" className="size-3.5 shrink-0 text-chat-foreground-faint" />
      <AgentStateDot state={row.dotState} size="sm" title={null} />
      <TextTooltip text={row.label}>
        <span className="min-w-0 truncate text-chat-foreground">{row.label}</span>
      </TextTooltip>
      <span className="ml-auto shrink-0 font-sans text-xs tabular-nums text-chat-foreground-faint">
        {row.status}
      </span>
    </>
  )
  const details = (
    <>
      {row.sentence === null ? null : (
        <p
          className={cn(
            'mt-0.5 pl-7 text-xs [overflow-wrap:anywhere]',
            row.dotState === 'failed' && 'text-destructive'
          )}
        >
          {row.sentence}
        </p>
      )}
      {row.output === null ? null : (
        <p className="mt-0.5 truncate pl-7 font-mono text-xs text-chat-foreground-faint">
          {row.output}
        </p>
      )}
    </>
  )
  return (
    <div className="min-w-0 py-0.5 font-sans text-sm leading-relaxed text-chat-foreground-faint">
      {canExpand ? (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-6 w-full items-center gap-1.5 rounded-md text-left hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {header}
            <ChevronRight
              aria-hidden="true"
              className={cn(
                'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
                open && 'rotate-90'
              )}
            />
          </button>
          <NativeChatExpandable open={open}>{details}</NativeChatExpandable>
        </>
      ) : (
        <>
          <div className="flex min-h-6 min-w-0 items-center gap-1.5">{header}</div>
          {details}
        </>
      )}
    </div>
  )
}

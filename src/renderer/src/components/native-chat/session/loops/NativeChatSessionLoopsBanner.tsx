import { ChevronDown, ChevronUp, Pause, Play, Repeat, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { cn } from '@/lib/class-names'
import { NativeChatComposerTabStrip } from '../../composer/controls/NativeChatComposerTabStrip'
import { NativeChatSessionLoopEditor } from './NativeChatSessionLoopEditor'
import type { NativeChatSessionLoopsState } from './use-structured-agent-session-loops'
import type { AgentSessionLoopDescriptor } from '../../../../../../shared/agent-session/session-loops/agent-session-loop-types'
import {
  formatAgentSessionLoopCountdown,
  formatAgentSessionLoopInterval
} from '../../../../../../shared/agent-session/session-loops/agent-session-loop-parser'

function LoopAction(props: {
  label: string
  onClick: () => void
  children: React.ReactNode
  expanded?: boolean
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={props.label}
          aria-expanded={props.expanded}
          onClick={props.onClick}
        >
          {props.children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {props.label}
      </TooltipContent>
    </Tooltip>
  )
}

function LoopRow(props: {
  loop: AgentSessionLoopDescriptor
  now: number
  showId: boolean
  expandedText: boolean
  canEdit: boolean
  onAction: NativeChatSessionLoopsState['execute']
}): React.JSX.Element {
  const t = useTranslate()
  const { loop, now, showId, expandedText, onAction } = props
  const intervalLabel = formatAgentSessionLoopInterval(loop.intervalMs)
  const timingLabel =
    loop.status === 'paused'
      ? t('components.native-chat.loop.paused', 'Paused')
      : loop.pendingWhileBusy
        ? t('components.native-chat.loop.waitingIdle', 'Waiting for idle')
        : loop.nextRunAt !== null
          ? t('components.native-chat.loop.nextIn', 'in {{time}}', {
              time: formatAgentSessionLoopCountdown(loop.nextRunAt - now)
            })
          : null

  return (
    <div
      className="flex items-start gap-2 py-1 pr-1 pl-3"
      data-native-chat-session-loop-id={loop.id}
    >
      <Repeat aria-hidden className="mt-1 size-3.5 shrink-0" />
      <p className={cn('min-w-0 flex-1 py-0.5', expandedText ? 'break-words' : 'truncate')}>
        <span className="font-semibold text-foreground">
          {showId
            ? `${loop.id} · ${intervalLabel}`
            : t('components.native-chat.loop.everyInterval', 'Loop · {{interval}}', {
                interval: intervalLabel
              })}
        </span>{' '}
        <span className={expandedText ? 'whitespace-pre-wrap' : undefined}>{loop.prompt}</span>
        {timingLabel ? <span className="tabular-nums">{` • ${timingLabel}`}</span> : null}
        {loop.runCount > 0 ? (
          <span className="tabular-nums">
            {` • ${t('components.native-chat.loop.runs', '{{count}} runs', {
              count: loop.runCount,
              defaultValue_one: '{{count}} run'
            })}`}
          </span>
        ) : null}
      </p>
      <div className="flex shrink-0 items-center">
        {props.canEdit ? <NativeChatSessionLoopEditor loop={loop} onAction={onAction} /> : null}
        {loop.status === 'active' ? (
          <LoopAction
            label={t('components.native-chat.loop.pause', 'Pause loop')}
            onClick={() => onAction({ action: 'pause', loopId: loop.id })}
          >
            <Pause className="size-3.5" />
          </LoopAction>
        ) : (
          <LoopAction
            label={t('components.native-chat.loop.resume', 'Resume loop')}
            onClick={() => onAction({ action: 'resume', loopId: loop.id })}
          >
            <Play className="size-3.5" />
          </LoopAction>
        )}
        <LoopAction
          label={t('components.native-chat.loop.stop', 'Stop loop')}
          onClick={() => onAction({ action: 'stop', loopId: loop.id })}
        >
          <Trash2 className="size-3.5" />
        </LoopAction>
      </div>
    </div>
  )
}

export function NativeChatSessionLoopsBanner(props: {
  loops: readonly AgentSessionLoopDescriptor[]
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  isVisible: boolean
  canEdit: boolean
  onAction: NativeChatSessionLoopsState['execute']
}): React.JSX.Element | null {
  const t = useTranslate()
  const { loops, expanded, onExpandedChange, isVisible, onAction } = props
  const hasActive = loops.some((loop) => loop.status === 'active')
  const now = useNow(1_000, isVisible && hasActive)

  if (loops.length === 0) {
    return null
  }

  if (loops.length === 1) {
    const single = loops[0]!
    return (
      <NativeChatComposerTabStrip layout="stack" data-native-chat-session-loops={single.status}>
        <div className="flex items-start">
          <div className="min-w-0 flex-1">
            <LoopRow
              key={single.id}
              canEdit={props.canEdit}
              loop={single}
              now={now}
              showId={false}
              expandedText={expanded}
              onAction={onAction}
            />
          </div>
          <div className="flex shrink-0 items-center py-1 pr-1">
            <LoopAction
              label={
                expanded
                  ? t('components.native-chat.loop.collapse', 'Collapse loop details')
                  : t('components.native-chat.loop.expand', 'Show loop details')
              }
              expanded={expanded}
              onClick={() => onExpandedChange(!expanded)}
            >
              {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </LoopAction>
          </div>
        </div>
      </NativeChatComposerTabStrip>
    )
  }

  const activeLoops = loops.filter((loop) => loop.status === 'active')
  const nextRunAt = activeLoops.reduce<number | null>(
    (earliest, loop) =>
      loop.nextRunAt !== null && (earliest === null || loop.nextRunAt < earliest)
        ? loop.nextRunAt
        : earliest,
    null
  )

  return (
    <NativeChatComposerTabStrip
      layout="stack"
      data-native-chat-session-loops={activeLoops.length > 0 ? 'active' : 'paused'}
    >
      <div className="flex items-start gap-2 py-1 pr-1 pl-3">
        <Repeat aria-hidden className="mt-1 size-3.5 shrink-0" />
        <p className="min-w-0 flex-1 truncate py-0.5">
          <span className="font-semibold text-foreground">
            {t('components.native-chat.loop.count', '{{count}} loops', { count: loops.length })}
          </span>
          <span className="tabular-nums">
            {activeLoops.length > 0
              ? ` • ${t('components.native-chat.loop.activeCount', '{{count}} active', {
                  count: activeLoops.length
                })}`
              : ` • ${t('components.native-chat.loop.allPaused', 'All paused')}`}
          </span>
          {nextRunAt !== null ? (
            <span className="tabular-nums">
              {` • ${t('components.native-chat.loop.nextIn', 'in {{time}}', {
                time: formatAgentSessionLoopCountdown(nextRunAt - now)
              })}`}
            </span>
          ) : null}
        </p>
        <div className="flex shrink-0 items-center">
          {activeLoops.length > 0 ? (
            <LoopAction
              label={t('components.native-chat.loop.pauseAll', 'Pause all loops')}
              onClick={() => onAction({ action: 'pause' })}
            >
              <Pause className="size-3.5" />
            </LoopAction>
          ) : (
            <LoopAction
              label={t('components.native-chat.loop.resumeAll', 'Resume all loops')}
              onClick={() => onAction({ action: 'resume' })}
            >
              <Play className="size-3.5" />
            </LoopAction>
          )}
          <LoopAction
            label={t('components.native-chat.loop.stopAll', 'Stop all loops')}
            onClick={() => onAction({ action: 'stop' })}
          >
            <Trash2 className="size-3.5" />
          </LoopAction>
          <LoopAction
            label={
              expanded
                ? t('components.native-chat.loop.collapse', 'Collapse loop details')
                : t('components.native-chat.loop.expand', 'Show loop details')
            }
            expanded={expanded}
            onClick={() => onExpandedChange(!expanded)}
          >
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </LoopAction>
        </div>
      </div>
      {expanded ? (
        <div className="border-t border-border/50">
          {loops.map((loop) => (
            <LoopRow
              key={loop.id}
              canEdit={props.canEdit}
              loop={loop}
              now={now}
              showId={true}
              expandedText={true}
              onAction={onAction}
            />
          ))}
        </div>
      ) : null}
    </NativeChatComposerTabStrip>
  )
}

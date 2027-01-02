import React, { useCallback, useId, useState } from 'react'
import { ChevronRight, Coins, Users } from 'lucide-react'
import { AgentStateDot, agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import {
  AGENT_ROLLUP_STATES,
  agentRollupStateCount,
  rollupAgentEntries,
  type AgentRollupEntry,
  type AgentRollupState
} from './agent-tree-rollup-model'

const ROLLUP_STATE_DOT: Record<AgentRollupState, 'working' | 'waiting' | 'failed' | 'done'> = {
  working: 'working',
  waiting: 'waiting',
  failed: 'failed',
  done: 'done',
  idle: 'waiting'
}

function formatTokens(value: number, intlLocale: string): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`
  }
  return value.toLocaleString(intlLocale)
}

function RollupStateChip({
  state,
  count,
  t
}: {
  state: AgentRollupState
  count: number
  t: Translate
}): React.JSX.Element {
  const label = agentStateLabel(ROLLUP_STATE_DOT[state], t)
  return (
    <span
      className="inline-flex items-center gap-1 text-2xs text-muted-foreground tabular-nums"
      title={`${label}: ${count}`}
    >
      <AgentStateDot state={ROLLUP_STATE_DOT[state]} size="sm" title={null} />
      <span aria-hidden>{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/**
 * Folded summary of every agent below one lineage root. States come from real rows and the
 * token total only appears when the host recorded at least one arm, so nothing is invented.
 */
export function AgentLineageRollupBadge({
  entries,
  className,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange
}: {
  entries: readonly AgentRollupEntry[]
  className?: string
  defaultOpen?: boolean
  /** Lane-owned disclosure state, so folding survives virtual unmounts on the board. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const detailId = useId()
  const rollup = rollupAgentEntries(entries)
  const open = controlledOpen ?? uncontrolledOpen
  const toggleOpen = useCallback(() => {
    const next = !open
    if (onOpenChange) {
      onOpenChange(next)
      return
    }
    setUncontrolledOpen(next)
  }, [onOpenChange, open])

  if (rollup.agentCount === 0) {
    return null
  }

  const recordedTotal = rollup.observedTokens
  const stateSummary = AGENT_ROLLUP_STATES.filter(
    (state) => agentRollupStateCount(rollup, state) > 0
  )

  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={(event) => {
          event.stopPropagation()
          toggleOpen()
        }}
        className="group/rollup flex min-h-6 w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md py-0.5 text-left text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
      >
        <ChevronRight
          aria-hidden
          className={cn(
            'size-3 shrink-0 transition-transform motion-reduce:transition-none',
            open && 'rotate-90'
          )}
        />
        <Users aria-hidden className="size-3 shrink-0" />
        <span className="min-w-0 truncate tabular-nums">
          {t('components.dashboard.agentRollup.agents', '{{count}} agents', {
            count: rollup.agentCount,
            defaultValue_one: '{{count}} agent'
          })}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {stateSummary.map((state) => (
            <RollupStateChip
              key={state}
              state={state}
              count={agentRollupStateCount(rollup, state)}
              t={t}
            />
          ))}
        </span>
        {recordedTotal !== undefined ? (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 tabular-nums">
            <Coins aria-hidden className="size-3" />
            {t('components.dashboard.agentRollup.tokens', '{{tokens}} tok', {
              tokens: formatTokens(recordedTotal, intlLocale)
            })}
          </span>
        ) : null}
      </button>
      {open ? (
        <ul id={detailId} className="ml-5 mt-0.5 flex flex-col gap-0.5">
          {entries.map((entry) => (
            <li
              key={entry.paneKey}
              className="flex min-w-0 items-center gap-1.5 py-0.5 text-2xs text-muted-foreground"
            >
              <AgentStateDot state={ROLLUP_STATE_DOT[entry.state]} size="sm" title={null} />
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              {entry.observedTokens !== undefined ? (
                <span className="shrink-0 tabular-nums">
                  {formatTokens(entry.observedTokens, intlLocale)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

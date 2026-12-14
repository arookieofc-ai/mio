import { useEffect, useState } from 'react'
import { Check, CheckCheck, ChevronRight, CircleAlert, ExternalLink } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import type { AwayGroup, AwaySummaryGroups, AttentionInboxItem } from './attention-inbox-projection'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'

const GROUP_ORDER: readonly AwayGroup[] = ['needs-you', 'failed', 'done']

const AWAY_GROUP_PRESENTATION = {
  'needs-you': {
    label: (t: Translate) => t('dashboardAwaySummary.group.needsYou', 'Needs you'),
    icon: () => <CircleAlert className="size-3 text-agent-question" aria-hidden />
  },
  failed: {
    label: (t: Translate) => t('dashboardAwaySummary.group.failed', 'Failed'),
    icon: () => <CircleAlert className="size-3 text-destructive" aria-hidden />
  },
  done: {
    label: (t: Translate) => t('dashboardAwaySummary.group.done', 'Done'),
    icon: () => <Check className="size-3 text-muted-foreground" aria-hidden />
  }
} satisfies Record<AwayGroup, { label: (t: Translate) => string; icon: () => React.JSX.Element }>

function awayGroupRows(groups: AwaySummaryGroups, group: AwayGroup): AttentionInboxItem[] {
  switch (group) {
    case 'needs-you':
      return groups.needsYou
    case 'failed':
      return groups.failed
    case 'done':
      return groups.done
  }
}

function AwayRow({
  item,
  group,
  now,
  onOpen
}: {
  item: AttentionInboxItem
  group: AwayGroup
  now: number
  onOpen: (item: AttentionInboxItem) => void
}): React.JSX.Element {
  const t = useTranslate()
  const openLabel = t('dashboardAwaySummary.actions.openLabel', 'Open {{title}}', {
    title: item.title
  })
  return (
    <div className="flex min-h-9 items-center gap-2 rounded-md px-2 py-1 hover:bg-accent/40">
      <span className="inline-flex shrink-0">
        <AgentTypeIcon agentType={item.agentType} size={12} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            'truncate text-xs',
            item.unseen ? 'font-semibold text-foreground' : 'text-foreground'
          )}
        >
          {item.title}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-3xs text-muted-foreground">
          <span className="truncate">{item.worktreeName}</span>
          {group === 'needs-you' ? null : (
            <>
              <span aria-hidden>·</span>
              <span className="shrink-0 tabular-nums">
                {formatUiRelativeTime(item.timestamp - now)}
              </span>
            </>
          )}
        </span>
      </span>
      <Button
        variant="ghost-muted"
        size="xs-compact"
        onClick={() => onOpen(item)}
        aria-label={openLabel}
      >
        <ExternalLink className="size-3" aria-hidden />
        {t('dashboardAwaySummary.actions.open', 'Open')}
      </Button>
    </div>
  )
}

type DashboardAwaySummaryBannerProps = {
  groups: AwaySummaryGroups
  /** Real seen cursor; null means the user has not marked a recap seen yet. */
  seenAt: number | null
  /** Inject the clock in fixtures; omitted hosts tick every 30s. */
  now?: number
  defaultOpen?: boolean
  onOpen: (item: AttentionInboxItem) => void
  onMarkSeen: () => void
}

/** Recap of what landed while away; Needs-you rows persist, failures and completions follow the cursor. */
export function DashboardAwaySummaryBanner({
  groups,
  seenAt,
  now,
  defaultOpen = true,
  onOpen,
  onMarkSeen
}: DashboardAwaySummaryBannerProps): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(defaultOpen)
  const [currentNow, setCurrentNow] = useState(() => Date.now())
  useEffect(
    () =>
      installWindowVisibilityInterval({
        run: () => setCurrentNow(Date.now()),
        intervalMs: 30_000
      }),
    []
  )
  const clock = now ?? currentNow
  const total = groups.needsYou.length + groups.failed.length + groups.done.length
  const headline =
    seenAt === null
      ? t('dashboardAwaySummary.subtitle.firstLook', 'Unread updates since your last visit')
      : t('dashboardAwaySummary.subtitle.sinceSeen', 'Updates since {{when}}', {
          when: formatUiRelativeTime(seenAt - clock)
        })

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <section
        aria-label={t('dashboardAwaySummary.title', 'While you were away')}
        className="rounded-xl border border-border/70 bg-card"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
              open && 'rotate-90'
            )}
            aria-hidden
          />
          <CollapsibleTrigger variant="summary" className="min-w-0 flex-1 text-left">
            <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold text-foreground">
                  {t('dashboardAwaySummary.title', 'While you were away')}
                </span>
                <span className="rounded-full bg-muted px-1.5 py-px text-3xs tabular-nums text-muted-foreground">
                  {t('dashboardAwaySummary.total', '{{count}} updates', { count: total })}
                </span>
              </span>
              <span className="truncate text-3xs text-muted-foreground">{headline}</span>
            </span>
          </CollapsibleTrigger>
          <div className="ml-auto flex items-center gap-1">
            {GROUP_ORDER.map((group) => {
              const count = awayGroupRows(groups, group).length
              return count === 0 ? null : (
                <span
                  key={group}
                  className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-2xs text-foreground tabular-nums"
                >
                  {AWAY_GROUP_PRESENTATION[group].icon()}
                  {AWAY_GROUP_PRESENTATION[group].label(t)}
                  <span className="text-muted-foreground">{count}</span>
                </span>
              )
            })}
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={onMarkSeen}
              disabled={total === 0 && seenAt !== null}
            >
              <CheckCheck className="size-3" aria-hidden />
              {t('dashboardAwaySummary.actions.markSeen', 'Mark recap seen')}
            </Button>
          </div>
        </div>
        <CollapsibleContent animation="height">
          <div className="flex flex-col divide-y divide-border/50 border-t border-border px-2 py-1">
            {GROUP_ORDER.map((group) => {
              const rows = awayGroupRows(groups, group)
              if (rows.length === 0) {
                return null
              }
              return (
                <div key={group} className="flex flex-col py-1.5">
                  <div className="flex items-center gap-1.5 px-2 py-1">
                    {AWAY_GROUP_PRESENTATION[group].icon()}
                    <span className="text-2xs font-medium tracking-wider uppercase text-muted-foreground">
                      {AWAY_GROUP_PRESENTATION[group].label(t)}
                    </span>
                    <span className="ml-auto text-2xs tabular-nums text-muted-foreground">
                      {rows.length}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    {rows.map((item) => (
                      <AwayRow
                        key={item.id}
                        item={item}
                        group={group}
                        now={clock}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

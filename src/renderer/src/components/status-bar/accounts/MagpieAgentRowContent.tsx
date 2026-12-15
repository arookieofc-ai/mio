import React from 'react'
import { GripVertical } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { UsageBar, UsageValue } from '../usage/usage-meter'
import { formatResetsInCaption } from '../usage/usage-reset-caption'
import {
  getMagpieWindowUsedPercent,
  parseMagpieAccountDisplay,
  type MagpieAgentAccountGroup
} from './magpie-account-menu-format'
import { parseMagpieResetAtMs } from './magpie-account-usage-sync'
import {
  formatMagpieSoonestReset,
  formatMagpieWindowShortName
} from './magpie-account-window-format'

export function MagpieAgentRowContent({
  group,
  display,
  mode,
  now,
  draggable
}: {
  group: MagpieAgentAccountGroup
  display: UsagePercentageDisplay
  mode: StatusBarUsageMode
  now: number
  draggable: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const activeDisplay = parseMagpieAccountDisplay(group.activeAccount)
  const measuredWindows = group.activeAccount.windows
    .map((window) => ({ window, usedPercent: getMagpieWindowUsedPercent(window) }))
    .filter(
      (
        entry
      ): entry is { window: (typeof group.activeAccount.windows)[number]; usedPercent: number } =>
        entry.usedPercent !== null
    )
  const primaryWindow = measuredWindows[0] ?? null
  const showDetails = mode === 'verbose' && measuredWindows.length > 0
  const soonestReset = showDetails
    ? formatMagpieSoonestReset(group.activeAccount.windows, now, intlLocale, t)
    : null

  return (
    <div className="group/magpie-row flex min-w-0 flex-1 flex-col gap-1 px-1.5 py-0.5">
      <div className="flex min-w-0 items-center gap-2">
        {draggable ? (
          <GripVertical
            aria-hidden="true"
            className="size-3 shrink-0 touch-none cursor-grab text-muted-foreground/40 transition-colors group-hover/magpie-row:text-muted-foreground"
          />
        ) : null}
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-3xs font-semibold uppercase text-muted-foreground">
          {group.displayName.charAt(0)}
        </span>
        <span className="min-w-0 shrink truncate text-[13px] font-medium text-foreground">
          {group.displayName}
          {group.activeAccount.plan ? (
            <span className="font-normal text-muted-foreground"> · {group.activeAccount.plan}</span>
          ) : null}
        </span>
        {group.accounts.length > 1 ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-3xs font-medium tabular-nums leading-none text-muted-foreground">
            {group.accounts.length}
          </span>
        ) : null}
        {soonestReset ? (
          <span className="shrink-0 text-2xs text-muted-foreground">{soonestReset}</span>
        ) : null}
        {showDetails ? (
          <span className="ml-auto min-w-0 truncate text-2xs text-muted-foreground">
            {activeDisplay.label}
          </span>
        ) : primaryWindow ? (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <UsageBar
              usedPercent={primaryWindow.usedPercent}
              display={display}
              className="h-[5px] w-[30px]"
            />
            <UsageValue
              usedPercent={primaryWindow.usedPercent}
              display={display}
              className="w-9 text-right text-xs font-medium"
            />
          </span>
        ) : (
          <span className="ml-auto min-w-0 truncate text-2xs text-muted-foreground">
            {activeDisplay.label}
          </span>
        )}
      </div>
      {showDetails ? (
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-2.5 gap-y-1',
            draggable ? 'pl-[46px]' : 'pl-[30px]'
          )}
        >
          {measuredWindows.slice(0, 3).map(({ window, usedPercent }) => {
            const resetCaption = formatResetsInCaption(
              parseMagpieResetAtMs(window.resetsAt),
              now,
              intlLocale,
              t
            )
            const tooltipParts = [
              formatMagpieWindowShortName(window.name, t),
              window.display,
              resetCaption
            ].filter(Boolean)
            return (
              <span
                key={window.name}
                title={tooltipParts.length > 0 ? tooltipParts.join(' · ') : undefined}
                className="flex shrink-0 items-center gap-1.5"
              >
                <span className="max-w-24 truncate text-3xs text-muted-foreground">
                  {formatMagpieWindowShortName(window.name, t)}
                </span>
                <UsageBar usedPercent={usedPercent} display={display} className="h-[5px] w-7" />
                <UsageValue usedPercent={usedPercent} display={display} className="text-2xs" />
              </span>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

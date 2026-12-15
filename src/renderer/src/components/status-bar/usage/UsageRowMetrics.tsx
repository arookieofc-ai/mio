import React from 'react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getTopScopedSection,
  getUrgentScopedSection,
  getUsageHeadlineSection,
  type UsageSection
} from './usage-headline-sections'
import {
  formatLocalizedResetDuration,
  formatResetsInCaption,
  validResetAt
} from './usage-reset-caption'
import { formatBareUsagePercentage, formatScopedUsageTitle } from './usage-percentage-label'
import { getUsageHealthTone } from './usage-health-tone'
import { UsageBar, UsageValue } from './usage-meter'
import { getBlockedUsageWindows } from '../../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { TextTooltip } from '@/components/ui/tooltip'

export function DetailMetric({
  section,
  label,
  display,
  title,
  blocked = false
}: {
  section: UsageSection
  label: string
  display: UsagePercentageDisplay
  title?: string
  blocked?: boolean
}): React.JSX.Element {
  return (
    <TextTooltip text={title}>
      <span
        data-usage-window={section.label}
        className={cn('flex shrink-0 items-center gap-1.5', blocked && 'opacity-50')}
      >
        <span className="text-[10px] text-muted-foreground">{label}</span>
        <UsageBar
          usedPercent={section.window.usedPercent}
          display={display}
          className="h-[5px] w-7"
        />
        <UsageValue
          usedPercent={section.window.usedPercent}
          display={display}
          className="text-[11px]"
        />
      </span>
    </TextTooltip>
  )
}

function ScopedUsageFlag({
  p,
  section,
  display
}: {
  p: ProviderRateLimits
  section: UsageSection
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <TextTooltip text={formatScopedUsageTitle(p, section, display, t)}>
      <span data-usage-scoped-urgent className="shrink-0 text-[11px] text-muted-foreground">
        {`${section.label} ${formatBareUsagePercentage(section.window.usedPercent, display, t)}`}
      </span>
    </TextTooltip>
  )
}

export function RowUsageSummary({
  p,
  display,
  now
}: {
  p: ProviderRateLimits
  display: UsagePercentageDisplay
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const headline = getUsageHeadlineSection(p, t)
  if (!headline) {
    // Why: a Fable/MCP-only reading is still a reading; show it where the value goes, at any level.
    const only = getTopScopedSection(p, t)
    return (
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {only ? (
          <TextTooltip text={formatScopedUsageTitle(p, only, display, t)}>
            <span
              data-usage-scoped-only
              className="text-right text-[12px] font-medium tabular-nums"
            >
              <span className="text-[11px] font-normal text-muted-foreground">{only.label}</span>{' '}
              {formatBareUsagePercentage(only.window.usedPercent, display, t)}
            </span>
          </TextTooltip>
        ) : (
          <span data-usage-not-checked className="text-[11px] text-muted-foreground">
            {t('auto.components.status.bar.UsageRosterPanel.notChecked', 'Not checked')}
          </span>
        )}
      </span>
    )
  }
  const scoped = getUrgentScopedSection(p, t)
  // Why: a nearly spent headline needs its own reset more than a scoped flag the Detailed line repeats.
  const showScoped = scoped !== null && getUsageHealthTone(headline.window.usedPercent) !== 'urgent'
  // Why: a window blocked by a spent one frees nothing at its own reset; name the blocker's.
  const blocker = getBlockedUsageWindows(p).get(headline.window)
  const resetsAt = validResetAt((blocker ?? headline.window).resetsAt)
  const resetLabel =
    resetsAt === null
      ? null
      : (formatLocalizedResetDuration(resetsAt, now, intlLocale) ??
        t('auto.components.status.bar.InlineUsageBars.now', 'now'))
  return (
    <span className="ml-auto flex shrink-0 items-center gap-2">
      {showScoped && scoped ? (
        <ScopedUsageFlag p={p} section={scoped} display={display} />
      ) : resetLabel ? (
        <span
          data-usage-reset
          aria-label={formatResetsInCaption(resetsAt, now, intlLocale, t) ?? undefined}
          className="text-[11px] text-muted-foreground @max-[340px]:hidden"
        >
          {resetLabel}
        </span>
      ) : null}
      <UsageBar
        usedPercent={headline.window.usedPercent}
        display={display}
        className="h-[5px] w-[30px]"
      />
      <UsageValue
        usedPercent={headline.window.usedPercent}
        display={display}
        className="w-9 text-right text-[12px] font-medium"
      />
    </span>
  )
}

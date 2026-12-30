import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MonthCalendar } from '@/components/ui/month-calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { formatLocalDay } from './usage-overview-daily-series'
import {
  ALL_USAGE_DATES,
  clampUsageDateRange,
  parseUsageDay,
  pickUsageDay,
  usagePresetRange,
  type UsageDateBounds,
  type UsageDateRange
} from './usage-date-range-model'

const PRESETS = ['today', '7d', '30d', '90d', 'all'] as const
const RANGE_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
}

function UsageDatePresets({
  preset,
  onSelect
}: {
  preset: UsageDateRange['preset']
  onSelect: (preset: (typeof PRESETS)[number]) => void
}): React.JSX.Element {
  const t = useTranslate()
  const labels = {
    today: t('stats.usageDates.today', 'Today'),
    all: t('stats.usageDates.all', 'All'),
    '7d': t('stats.usageDates.last7', '7d'),
    '30d': t('stats.usageDates.last30', '30d'),
    '90d': t('stats.usageDates.last90', '90d')
  }
  return (
    <SegmentedControl
      size="xs"
      className="max-w-full"
      wrap
      value={preset === 'custom' ? undefined : preset}
      options={PRESETS.map((value) => ({ value, label: labels[value] }))}
      ariaLabel={t('stats.usageDates.presets', 'Usage date presets')}
      onValueChange={onSelect}
    />
  )
}

export function UsageDateRangePicker({
  range,
  bounds,
  today,
  onChange
}: {
  range: UsageDateRange
  bounds: UsageDateBounds
  today: Date
  onChange: (range: UsageDateRange) => void
}): React.JSX.Element {
  const t = useTranslate()
  const formatter = uiDateTimeFormat(RANGE_DATE_FORMAT, useIntlLocale())
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(ALL_USAGE_DATES)
  const [hoverDate, setHoverDate] = useState<Date | null>(null)
  const pending = clampUsageDateRange(draft, bounds).startDay
  const hoveredDay = hoverDate ? formatLocalDay(hoverDate) : null
  const validHover =
    pending &&
    hoveredDay &&
    bounds.minDay &&
    hoveredDay >= bounds.minDay &&
    hoveredDay <= bounds.maxDay
      ? hoverDate
      : null
  const selectedStart = range.startDay ? parseUsageDay(range.startDay) : null
  const selectedEnd = range.endDay ? parseUsageDay(range.endDay) : null
  const label = selectedStart
    ? formatter.formatRange(selectedStart, selectedEnd ?? selectedStart)
    : t('stats.usageDates.pickRange', 'Date range')
  const pendingStart = pending ? parseUsageDay(pending) : null
  const preview = pendingStart
    ? formatter.formatRange(
        validHover && validHover < pendingStart ? validHover : pendingStart,
        validHover && validHover > pendingStart ? validHover : pendingStart
      )
    : label

  const changeOpen = (next: boolean): void => {
    setOpen(next)
    setDraft(ALL_USAGE_DATES)
    setHoverDate(null)
  }
  const selectPreset = (preset: (typeof PRESETS)[number]): void => {
    onChange(usagePresetRange(preset, bounds))
    setDraft(ALL_USAGE_DATES)
    setHoverDate(null)
  }
  const pickDay = (day: Date): void => {
    const next = pickUsageDay(clampUsageDateRange(draft, bounds), formatLocalDay(day), bounds)
    if (next.endDay) {
      onChange(next)
      changeOpen(false)
    } else {
      setDraft(next)
    }
  }
  const activePreset = pending ? 'custom' : range.preset

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <UsageDatePresets preset={range.preset} onSelect={selectPreset} />
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant={range.preset === 'custom' ? 'secondary' : 'outline'}
            size="toolbar"
            data-usage-date-range-trigger
            className="min-w-0 max-w-full"
            title={label}
          >
            <CalendarRange className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate tabular-nums">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={6}
          aria-label={t('stats.usageDates.pickRange', 'Date range')}
          wheelScroll
          className="w-72 max-w-[var(--radix-popover-content-available-width)]"
          onOpenAutoFocus={bounds.minDay ? (event) => event.preventDefault() : undefined}
        >
          <div className="max-h-[var(--radix-popover-content-available-height)] space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain p-3 scrollbar-sleek">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <UsageDatePresets preset={activePreset} onSelect={selectPreset} />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  onChange(ALL_USAGE_DATES)
                  changeOpen(false)
                }}
              >
                {t('stats.usageDates.reset', 'Reset')}
              </Button>
            </div>
            {bounds.minDay ? (
              <>
                <div className="border-b border-border/60 pb-2">
                  <p aria-live="polite" className="text-xs font-medium">
                    {pending
                      ? t('stats.usageDates.selectEnd', 'Select end date')
                      : t('stats.usageDates.selectStart', 'Select start date')}
                  </p>
                  {pendingStart || selectedStart ? (
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{preview}</p>
                  ) : null}
                </div>
                <MonthCalendar
                  rangeStart={pendingStart ?? selectedStart}
                  rangeEnd={pending ? null : selectedEnd}
                  hoverDate={validHover}
                  onDayHover={pending ? setHoverDate : undefined}
                  onSelect={pickDay}
                  today={today}
                  min={parseUsageDay(bounds.minDay)}
                  max={parseUsageDay(bounds.maxDay)}
                  autoFocus
                />
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('stats.usageDates.noDates', 'No recorded usage dates yet.')}
              </p>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

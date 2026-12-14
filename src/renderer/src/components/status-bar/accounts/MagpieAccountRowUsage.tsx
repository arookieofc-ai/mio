import React from 'react'
import { ArrowUpDown } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { MagpieFormattedWindowLine } from './magpie-account-window-format'
import {
  cycleMagpieAccountSortMode,
  type MagpieAccountSortMode,
  type MagpieRosterSortMode
} from './magpie-account-sorting'

export function MagpieAccountRowUsage({
  lines
}: {
  lines: readonly MagpieFormattedWindowLine[]
}): React.JSX.Element | null {
  if (lines.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col items-end gap-0.5 text-right text-2xs leading-tight tabular-nums text-muted-foreground">
      {lines.map((line) => (
        <span key={line.key} className="block max-w-full truncate">
          <span>{line.label} </span>
          <span
            className={cn(
              'font-medium',
              line.exhausted ? 'text-destructive' : 'text-foreground/90'
            )}
          >
            {line.percentText}
          </span>
          {line.resetText ? (
            <span className="text-muted-foreground"> · {line.resetText}</span>
          ) : null}
        </span>
      ))}
    </div>
  )
}

export function getMagpieAccountSortLabel(mode: MagpieAccountSortMode, t: Translate): string {
  switch (mode) {
    case 'remaining-desc':
      return t('settings.magpie.sort.remaining', 'Most left')
    case 'reset-asc':
      return t('settings.magpie.sort.soonestReset', 'Soonest reset')
    case 'active-first':
      return t('settings.magpie.sort.activeFirst', 'Active first')
    case 'default':
      return t('settings.magpie.sort.default', 'Default')
  }
}

export function getMagpieRosterSortLabel(mode: MagpieRosterSortMode, t: Translate): string {
  switch (mode) {
    case 'used-desc':
      return t('settings.magpie.sort.mostUsed', 'Most used')
    case 'remaining-desc':
      return t('settings.magpie.sort.remaining', 'Most left')
    case 'reset-asc':
      return t('settings.magpie.sort.soonestReset', 'Soonest reset')
    case 'name-asc':
      return t('settings.magpie.sort.name', 'Name')
    case 'manual':
      return t('settings.magpie.sort.custom', 'Custom')
    case 'default':
      return t('settings.magpie.sort.default', 'Default')
  }
}

export function MagpieAccountSortButton({
  mode,
  onChange
}: {
  mode: MagpieAccountSortMode
  onChange: (mode: MagpieAccountSortMode) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = getMagpieAccountSortLabel(mode, t)
  const title = t('settings.magpie.sort.cycleAccountSort', 'Sort accounts: {{mode}}', {
    mode: label
  })
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onPointerDown={(event) => {
        event.stopPropagation()
      }}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onChange(cycleMagpieAccountSortMode(mode))
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-2xs font-normal normal-case tracking-normal text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <ArrowUpDown className="size-3 shrink-0" />
      <span>{label}</span>
    </button>
  )
}

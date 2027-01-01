import React from 'react'
import { RefreshCw, Server } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

export function PortsPanelRefreshHeader({
  refreshing,
  disabled,
  onRefresh
}: {
  refreshing: boolean
  disabled?: boolean
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const refreshLabel = t('auto.components.right.sidebar.PortsPanel.7822e3edc6', 'Refresh Ports')
  return (
    <div className="flex items-center justify-between px-3 py-2 border-b border-border">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {t('auto.components.right.sidebar.PortsPanel.6bc058dbe1', 'Ports')}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-foreground"
            onClick={onRefresh}
            disabled={disabled ?? refreshing}
            aria-label={refreshLabel}
          >
            <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {refreshLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

export function PortsPanelUnavailableNotice({
  targetLabel,
  reason
}: {
  targetLabel: string
  reason: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="px-3 py-2 text-xs text-muted-foreground border-b border-border">
      {t(
        'auto.components.right.sidebar.PortsPanel.f59c783b7a',
        'Port scan unavailable on {{value0}}: {{value1}}',
        { value0: targetLabel, value1: reason }
      )}
    </div>
  )
}

export function PortsPanelEmptyState({
  message,
  fullHeight = false
}: {
  message: string
  fullHeight?: boolean
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-4 text-center text-muted-foreground',
        fullHeight ? 'h-full' : 'flex-1'
      )}
    >
      <Server size={32} className="mb-3 opacity-50" />
      <p className="text-sm">{message}</p>
    </div>
  )
}

/** Pointer clicks blur row action buttons so hover-revealed controls don't keep a focus ring. */
export function runPortRowButtonClick(
  event: React.MouseEvent<HTMLButtonElement>,
  action: (pointerEvent?: React.MouseEvent<HTMLButtonElement>) => void
): void {
  action(event.detail > 0 ? event : undefined)
  if (event.detail > 0) {
    event.currentTarget.blur()
  }
}

import React from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { RefreshCw, Repeat } from 'lucide-react'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import { AccountSwitchList } from './AccountSwitchList'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import { MagpieAgentRowContent } from './MagpieAgentRowContent'
import { MagpieAccountRowUsage, MagpieAccountSortButton } from './MagpieAccountRowUsage'
import {
  parseMagpieAccountDisplay,
  type MagpieAgentAccountGroup
} from './magpie-account-menu-format'
import type { MagpieAccountSortMode } from './magpie-account-sorting'
import {
  formatMagpieAccountTooltip,
  formatMagpieAccountWindowLines
} from './magpie-account-window-format'

export function MagpieSortableRosterRow({
  group,
  sortedAccounts,
  display,
  mode,
  now,
  canReorder,
  isAnyDragging,
  isSubOpen,
  onSubOpenChange,
  onKeyboardMove,
  accountSortMode,
  onAccountSortModeChange,
  autoFailoverEnabled,
  onAutoFailoverEnabledChange,
  busy,
  onSwitch,
  onRefreshSignIns,
  onManageInMagpie
}: {
  group: MagpieAgentAccountGroup
  sortedAccounts: readonly MagpieSubscriptionAccount[]
  display: UsagePercentageDisplay
  mode: StatusBarUsageMode
  now: number
  canReorder: boolean
  isAnyDragging: boolean
  isSubOpen: boolean
  onSubOpenChange: (open: boolean) => void
  onKeyboardMove: (delta: -1 | 1) => void
  accountSortMode: MagpieAccountSortMode
  onAccountSortModeChange: (mode: MagpieAccountSortMode) => void
  autoFailoverEnabled: boolean
  onAutoFailoverEnabledChange: (enabled: boolean) => void
  busy: boolean
  onSwitch: (agent: string, target: string) => void
  onRefreshSignIns: () => void
  onManageInMagpie: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({
      id: group.agent,
      disabled: !canReorder
    })
  const verticalTransform = transform ? { ...transform, x: 0 } : null

  return (
    <div
      ref={setNodeRef}
      data-magpie-roster-row={group.agent}
      data-dragging={isDragging ? '' : undefined}
      style={{
        transform: CSS.Translate.toString(verticalTransform),
        transition
      }}
      className={cn(
        'relative',
        isDragging && 'z-10 rounded-md bg-popover/95 shadow-sm ring-1 ring-ring/40'
      )}
    >
      <DropdownMenuSub
        open={!isAnyDragging && isSubOpen}
        onOpenChange={(nextOpen) => onSubOpenChange(nextOpen && !isAnyDragging)}
      >
        <DropdownMenuSubTrigger
          ref={setActivatorNodeRef}
          {...(canReorder ? listeners : undefined)}
          className={cn(
            'w-full items-center',
            canReorder && (isDragging ? 'cursor-grabbing' : 'cursor-grab')
          )}
          onPointerMove={(event) => {
            if (isAnyDragging) {
              event.preventDefault()
            }
          }}
          onKeyDown={(event) => {
            if (
              canReorder &&
              event.altKey &&
              (event.key === 'ArrowUp' || event.key === 'ArrowDown')
            ) {
              event.preventDefault()
              event.stopPropagation()
              onKeyboardMove(event.key === 'ArrowDown' ? 1 : -1)
            }
          }}
        >
          <MagpieAgentRowContent
            group={group}
            display={display}
            mode={mode}
            now={now}
            draggable={canReorder}
          />
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent
          {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
          collisionPadding={{ top: 8, bottom: 32, left: 8, right: 8 }}
          scrollable
          className="w-[400px] max-w-[calc(100vw-1rem)]"
        >
          <AccountSwitchList
            heading={group.displayName}
            headerAction={
              sortedAccounts.length > 1 ? (
                <MagpieAccountSortButton
                  mode={accountSortMode}
                  onChange={onAccountSortModeChange}
                />
              ) : undefined
            }
          >
            {sortedAccounts.map((account) => {
              const accountDisplay = parseMagpieAccountDisplay(account)
              const detail = !account.on
                ? accountDisplay.detail
                  ? `${accountDisplay.detail} · ${t('settings.magpie.accounts.off', 'off')}`
                  : t('settings.magpie.accounts.off', 'off')
                : accountDisplay.detail
              const windowLines = formatMagpieAccountWindowLines(
                account.windows,
                display,
                now,
                intlLocale,
                t
              )
              const tooltip = formatMagpieAccountTooltip(account, display, now, intlLocale, t)
              return (
                <AccountSwitchRowItem
                  key={`${account.agent}:${account.user}`}
                  label={accountDisplay.label}
                  detail={detail}
                  tooltip={tooltip}
                  usageClassName="w-auto max-w-56"
                  active={account.active}
                  disabled={busy || account.active || !account.on}
                  onSelect={(event) => {
                    event.preventDefault()
                    if (!account.active && account.on) {
                      onSwitch(account.agent, accountDisplay.target)
                    }
                  }}
                >
                  <MagpieAccountRowUsage lines={windowLines} />
                </AccountSwitchRowItem>
              )
            })}
          </AccountSwitchList>
          <DropdownMenuSeparator />
          {sortedAccounts.length > 1 ? (
            <DropdownMenuCheckboxItem
              checked={autoFailoverEnabled}
              onSelect={(event) => {
                event.preventDefault()
                onAutoFailoverEnabledChange(!autoFailoverEnabled)
              }}
            >
              <Repeat className="size-3.5" />
              {t(
                'settings.magpie.accounts.autoSwitchOnExhausted',
                'Auto-switch when quota runs out'
              )}
            </DropdownMenuCheckboxItem>
          ) : null}
          <DropdownMenuItem
            disabled={busy}
            onSelect={(event) => {
              event.preventDefault()
              onRefreshSignIns()
            }}
          >
            <RefreshCw className="size-3.5" />
            {t('settings.magpie.accounts.refreshSignIns', 'Refresh sign-ins')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onManageInMagpie}>
            {t('settings.magpie.switcher.manageInMagpie', 'Manage in Magpie Gateway…')}
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </div>
  )
}

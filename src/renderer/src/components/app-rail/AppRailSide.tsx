import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { TopActivityOverflowMenu } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { AppRailPopupSide } from './app-rail-popup-side'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import { AppRailMoreMenu, useAppRailSlotCapacity } from './AppRailMoreMenu'
import { AppRailCustomizeMenu, type AppRailCustomizeRow } from './AppRailCustomizeMenu'
import { AppRailDestinationItems, AppRailToolsDropOverlay } from './AppRailDestinationItems'
import { renderRailEntryIcon } from './app-rail-entry-icons'
import { partitionUnifiedAppRailItems } from './app-rail-overflow'
import { railItemOwningFocus, useAppRailFocusRecovery } from './app-rail-focus-ownership'
import { appRailFocusedItem, appRailToolFocusId, handleAppRailKeyDown } from './app-rail-keyboard'
import { moveAppRailItemStep, resetAppRailToolOrder } from './app-rail-drag-end'

type AppRailSideProps = Omit<
  React.ComponentProps<typeof AppRailDestinationItems>,
  'tabStopItem' | 'onMoveItemStep' | 'onResetToolOrder'
> & {
  railRef?: React.Ref<HTMLDivElement>
  style?: React.CSSProperties
  reserveTitlebar: boolean
  customizeRows: AppRailCustomizeRow[]
  showCustomize: boolean
  account: Omit<React.ComponentProps<typeof AppRailAccountMenu>, 'tabStop'> | null
}

export function AppRailSide({
  railRef,
  style,
  reserveTitlebar,
  customizeRows,
  showCustomize,
  account,
  ...destinations
}: AppRailSideProps): React.JSX.Element {
  const { side, items, hostedTools, destinationLabel, destinationActive, activateEntry } =
    destinations
  const t = useTranslate()
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const attachToolbar = useCallback((node: HTMLDivElement | null) => {
    toolbarRef.current = node
    setToolbar(node)
  }, [])
  const transitionOwnerRef = useRef<string | null>(null)
  const rememberFocus = useCallback(() => {
    if (toolbarRef.current) {
      transitionOwnerRef.current =
        railItemOwningFocus(toolbarRef.current) ?? transitionOwnerRef.current
    }
  }, [])
  const capacity = useAppRailSlotCapacity(toolbar, rememberFocus)
  useLayoutEffect(
    () =>
      useAppStore.subscribe((state, prev) => {
        if (
          state.settings !== prev.settings ||
          state.mioProfileAuthStatus !== prev.mioProfileAuthStatus ||
          state.activityBarSideById !== prev.activityBarSideById ||
          state.activityBarPosition !== prev.activityBarPosition ||
          state.activeView !== prev.activeView
        ) {
          rememberFocus()
        }
      }),
    [rememberFocus]
  )

  const hiddenActive = hostedTools?.hiddenActiveItem
  const { visible, folded, more } = partitionUnifiedAppRailItems(
    items,
    capacity - Number(Boolean(hiddenActive)),
    { account: Boolean(account), customize: showCustomize }
  )
  const focusId = (item: (typeof items)[number]) =>
    item.kind === 'entry' ? item.id : appRailToolFocusId(item.tool.id)
  const renderedItems = visible.map(focusId)
  if (more || showCustomize) {
    renderedItems.push(more ? 'more' : 'customize')
  }
  if (account) {
    renderedItems.push('account')
  }
  const isCurrent = (item: (typeof items)[number]) =>
    item.kind === 'entry' ? destinationActive(item.id) : hostedTools?.effectiveTab === item.id
  const current = visible.find(isCurrent)
  const [lastFocusedItem, setLastFocusedItem] = useState<string | null>(null)
  const tabStopItem =
    lastFocusedItem && renderedItems.includes(lastFocusedItem)
      ? lastFocusedItem
      : current
        ? focusId(current)
        : folded.some(isCurrent)
          ? 'more'
          : account?.settingsActive
            ? 'account'
            : renderedItems[0]
  useAppRailFocusRecovery({ toolbarRef, transitionOwnerRef, renderedItems })

  const empty = renderedItems.length === 0 && !hiddenActive
  const sideLabel =
    side === 'left'
      ? t('activityBar.leftTools', 'Tools on the left')
      : t('activityBar.rightTools', 'Tools on the right')
  return (
    <AppRailPopupSide.Provider value={side === 'left' ? 'right' : 'left'}>
      <div
        className={`relative flex min-h-0 shrink-0 flex-col ${empty ? '' : 'h-full'} ${side === 'left' ? 'order-first' : 'order-last'}`}
      >
        {reserveTitlebar && (
          <div aria-hidden data-tauri-drag-region="" className="titlebar shrink-0" />
        )}
        {empty ? (
          <div
            className={`pointer-events-none absolute inset-y-0 w-10 ${side === 'left' ? 'left-0' : 'right-0'}`}
          >
            <AppRailToolsDropOverlay side={side} empty />
          </div>
        ) : (
          <nav
            aria-label={`${t('appRail.navigationLabel', 'App navigation')} · ${sideLabel}`}
            data-app-rail-nav={side}
            className={`relative flex min-h-0 w-10 flex-1 shrink-0 flex-col border-worktree-sidebar-border bg-worktree-sidebar ${side === 'left' ? 'border-r' : 'border-l'}`}
            style={style}
          >
            <AppRailToolsDropOverlay side={side} empty={false} />
            <div
              ref={attachToolbar}
              role="toolbar"
              aria-orientation="vertical"
              aria-label={t('appRail.toolsLabel', 'App tools')}
              className="flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden pt-2 pb-1"
              onKeyDownCapture={(event) => handleAppRailKeyDown(event, toolbarRef.current)}
              onFocus={(event) => {
                const item = appRailFocusedItem(event)
                if (item) {
                  setLastFocusedItem(item)
                }
              }}
            >
              <div ref={railRef} className="flex min-h-0 w-full flex-col items-center gap-2.5">
                <AppRailDestinationItems
                  {...destinations}
                  items={visible}
                  tabStopItem={tabStopItem}
                  onMoveItemStep={(key, offset) =>
                    moveAppRailItemStep(
                      visible.map((item) => item.orderKey),
                      hostedTools,
                      key,
                      offset
                    )
                  }
                  onResetToolOrder={resetAppRailToolOrder}
                />
                {hiddenActive && hostedTools.effectiveTab ? (
                  <TopActivityOverflowMenu
                    items={[hiddenActive]}
                    activeTab={hostedTools.effectiveTab}
                    onSelect={hostedTools.onSelect}
                    checksStatus={hostedTools.checksStatus}
                    arrangementItems={hostedTools.allItems}
                    activityBarPosition="side"
                    onChangeActivityBarPosition={(position) =>
                      position === 'top' && hostedTools.onUseTop()
                    }
                    isBotPage={hostedTools.isBotPage}
                    inAppRail
                  />
                ) : null}
                {more ? (
                  <AppRailMoreMenu
                    draggable={showCustomize}
                    tabStop={tabStopItem === 'more'}
                    customizeRows={customizeRows}
                    destinations={folded.map((item) => {
                      if (item.kind === 'tool') {
                        const ToolIcon = item.tool.icon
                        return {
                          id: item.orderKey,
                          label: item.tool.title,
                          icon: <ToolIcon size={14} aria-hidden />,
                          current: isCurrent(item),
                          onSelect: () => hostedTools?.onSelect(item.tool.id, false)
                        }
                      }
                      return {
                        id: item.id,
                        label: destinationLabel(item.id),
                        icon: renderRailEntryIcon(item.id, 14),
                        current: isCurrent(item),
                        onSelect: () => activateEntry(item.id)
                      }
                    })}
                  />
                ) : showCustomize ? (
                  <AppRailCustomizeMenu
                    rows={customizeRows}
                    tabStop={tabStopItem === 'customize'}
                  />
                ) : null}
              </div>
              {account && <AppRailAccountMenu {...account} tabStop={tabStopItem === 'account'} />}
            </div>
          </nav>
        )}
      </div>
    </AppRailPopupSide.Provider>
  )
}

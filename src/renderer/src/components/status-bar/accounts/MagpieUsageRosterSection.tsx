import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { ArrowUpDown, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  subscribeMagpieCache
} from '@/runtime/magpie/magpie-query-cache'
import { useMagpieAutoFailoverEnabled } from '@/runtime/magpie/magpie-auto-failover'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { useResetCountdownClock } from '../usage/useResetCountdownClock'
import { runMagpieAccountsMutation } from './magpie-account-menu-actions'
import { getMagpieRosterSortLabel } from './MagpieAccountRowUsage'
import { MagpieSortableRosterRow } from './MagpieSortableRosterRow'
import {
  groupMagpieAccountsByAgent,
  openMagpieAccountsSettings
} from './magpie-account-menu-format'
import {
  cycleMagpieRosterSortMode,
  reorderMagpieAgentOrder,
  sortMagpieAccounts,
  sortMagpieAgentGroups,
  useMagpieAccountSortMode,
  useMagpieRosterSort
} from './magpie-account-sorting'
import { collectMagpieResetTimestamps } from './magpie-account-usage-sync'

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

export function MagpieUsageRosterSection({
  target,
  representedProviders,
  display,
  mode,
  onSwitched
}: {
  target: RuntimeClientTarget
  representedProviders: readonly string[]
  display: UsagePercentageDisplay
  mode: StatusBarUsageMode
  onSwitched?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [accounts, setAccounts] = useState<MagpieSubscriptionAccount[] | null>(() =>
    getMagpieCachedValue<MagpieSubscriptionAccount[]>(buildTarget(environmentId), 'accounts')
  )
  const [loading, setLoading] = useState(() => accounts === null)
  const [busy, setBusy] = useState(false)
  const [draggingAgent, setDraggingAgent] = useState<string | null>(null)
  const [openSubAgent, setOpenSubAgent] = useState<string | null>(null)
  const mountedRef = useRef(true)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const {
    mode: rosterSortMode,
    manualOrder,
    setMode: setRosterSortMode,
    setManualOrder
  } = useMagpieRosterSort()
  const [accountSortMode, setAccountSortMode] = useMagpieAccountSortMode()
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useMagpieAutoFailoverEnabled()

  useEffect(() => {
    mountedRef.current = true
    const rpcTarget = buildTarget(environmentId)
    const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
    if (cached) {
      setAccounts(cached)
      setLoading(false)
    } else {
      setAccounts(null)
      setLoading(true)
    }
    const unsubscribe = subscribeMagpieCache(rpcTarget, 'accounts', () => {
      const next = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
      if (next && mountedRef.current) {
        setAccounts(next)
        setLoading(false)
      }
    })
    void loadMagpieCached({
      target: rpcTarget,
      sliceKey: 'accounts',
      loader: async () =>
        (await callRuntimeRpc<MagpieAccountsResponse>(rpcTarget, 'magpie.accounts', {})).accounts
    })
      .then((next) => {
        if (mountedRef.current) {
          setAccounts(next)
          setLoading(false)
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setLoading(false)
        }
      })
    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [environmentId])

  const runRosterAccountMutation = useCallback(
    (
      method: 'magpie.switchAccount' | 'magpie.refreshAccounts',
      params: Record<string, unknown>,
      successMessage: string
    ) => {
      if (busy) {
        return
      }
      setBusy(true)
      void runMagpieAccountsMutation({
        target: buildTarget(environmentId),
        method,
        params,
        successMessage,
        onAccounts: (next) => {
          if (mountedRef.current) {
            setAccounts(next)
          }
        },
        onSwitched,
        onError: (message) => toast.error(message),
        onDone: () => {
          if (mountedRef.current) {
            setBusy(false)
          }
        }
      })
    },
    [busy, environmentId, onSwitched]
  )

  const handleSwitch = useCallback(
    (switchAgent: string, switchTarget: string) =>
      runRosterAccountMutation(
        'magpie.switchAccount',
        { agent: switchAgent, target: switchTarget },
        t('settings.magpie.accounts.switched', 'Account switched.')
      ),
    [runRosterAccountMutation, t]
  )

  const handleRefreshSignIns = useCallback(
    () =>
      runRosterAccountMutation(
        'magpie.refreshAccounts',
        {},
        t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.')
      ),
    [runRosterAccountMutation, t]
  )

  const rawGroups = useMemo(
    () => groupMagpieAccountsByAgent(accounts ?? [], representedProviders),
    [accounts, representedProviders]
  )
  const now = useResetCountdownClock(collectMagpieResetTimestamps(accounts ?? []))
  const groups = useMemo(
    () => sortMagpieAgentGroups(rawGroups, rosterSortMode, manualOrder, now),
    [rawGroups, rosterSortMode, manualOrder, now]
  )
  const groupAgents = useMemo(() => groups.map((group) => group.agent), [groups])

  if (!loading && groups.length === 0) {
    return null
  }

  const canReorder = groups.length > 1
  const rosterSortLabel = getMagpieRosterSortLabel(rosterSortMode, t)
  const rosterSortTitle = t('settings.magpie.sort.cycleRosterSort', 'Sort providers: {{mode}}', {
    mode: rosterSortLabel
  })

  return (
    <>
      <div className="border-t border-border/70" />
      <div className="flex items-center justify-between gap-2 px-3.5 pb-1 pt-2">
        <span className="text-2xs font-medium text-muted-foreground">
          {t('settings.magpie.switcher.heading', 'Magpie accounts')}
        </span>
        <div className="flex items-center gap-1.5">
          {canReorder ? (
            <button
              type="button"
              title={rosterSortTitle}
              aria-label={rosterSortTitle}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setRosterSortMode(cycleMagpieRosterSortMode(rosterSortMode, manualOrder.length > 0))
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ArrowUpDown className="size-3 shrink-0" />
              <span>{rosterSortLabel}</span>
            </button>
          ) : null}
          {loading ? <RefreshCw size={11} className="animate-spin text-muted-foreground" /> : null}
        </div>
      </div>
      {groups.length > 0 ? (
        <div className="max-h-[min(240px,35vh)] overflow-x-hidden overflow-y-auto scrollbar-sleek">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={({ active }) => {
              setOpenSubAgent(null)
              setDraggingAgent(String(active.id))
            }}
            onDragEnd={({ active, over }) => {
              setDraggingAgent(null)
              if (!over || active.id === over.id) {
                return
              }
              setManualOrder(
                reorderMagpieAgentOrder(groupAgents, String(active.id), String(over.id))
              )
            }}
            onDragCancel={() => setDraggingAgent(null)}
          >
            <SortableContext items={groupAgents} strategy={verticalListSortingStrategy}>
              {groups.map((group, index) => {
                const sortedAccounts = sortMagpieAccounts(group.accounts, accountSortMode, now)
                return (
                  <MagpieSortableRosterRow
                    key={group.agent}
                    group={group}
                    sortedAccounts={sortedAccounts}
                    display={display}
                    mode={mode}
                    now={now}
                    canReorder={canReorder}
                    isAnyDragging={draggingAgent !== null}
                    isSubOpen={openSubAgent === group.agent}
                    onSubOpenChange={(nextOpen) => setOpenSubAgent(nextOpen ? group.agent : null)}
                    onKeyboardMove={(delta) => {
                      const targetAgent = groupAgents[index + delta]
                      if (targetAgent) {
                        setManualOrder(
                          reorderMagpieAgentOrder(groupAgents, group.agent, targetAgent)
                        )
                      }
                    }}
                    accountSortMode={accountSortMode}
                    onAccountSortModeChange={setAccountSortMode}
                    autoFailoverEnabled={autoFailoverEnabled}
                    onAutoFailoverEnabledChange={setAutoFailoverEnabled}
                    busy={busy}
                    onSwitch={handleSwitch}
                    onRefreshSignIns={handleRefreshSignIns}
                    onManageInMagpie={() => openMagpieAccountsSettings(buildTarget(environmentId))}
                  />
                )
              })}
            </SortableContext>
          </DndContext>
        </div>
      ) : null}
    </>
  )
}

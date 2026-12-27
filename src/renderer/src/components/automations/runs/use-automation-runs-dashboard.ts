import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLatestRef } from '@/hooks/useLatestRef'
import type { AutomationAuthorityRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import { ownerKey } from '../../../../../shared/automations/ownership/automation-owner-key'
import {
  capturedAutomationOwner,
  capturedAutomationOwnerKey
} from '../hosts/automation-captured-owner'
import {
  getAutomationHostTargetKey,
  listAutomationRunsForTarget,
  type AutomationHostTarget
} from '../hosts/automation-host-client'
import type { AutomationListRow } from '../listing/automation-list-row-identity'
import { subscribeAutomationHostInvalidation } from '../hosts/automation-host-invalidation-window-events'
import {
  dispatchAutomationRunHistoryPage,
  type AutomationDispatchContext
} from '../hosts/automation-row-action-dispatch'
import {
  buildAutomationRunsDashboardEntries,
  getAutomationRunsScope,
  projectAutomationRunsDashboardRun,
  type AutomationRunsDashboardRun,
  type AutomationRunsDashboardFailure
} from './automation-runs-dashboard-model'

const FETCH_CONCURRENCY = 4
// Fetch the persistence bound of 100 final runs per automation to keep summary cards complete without another scan.
const RUNS_PAGE_SIZE = 100

type DashboardState = {
  entries: ReturnType<typeof buildAutomationRunsDashboardEntries>
  failures: AutomationRunsDashboardFailure[]
  loading: boolean
  nextCursors: ReadonlyMap<string, string>
  hasMore: boolean
  loadMore: () => void
}

const EMPTY_STATE: DashboardState = {
  entries: [],
  failures: [],
  loading: false,
  nextCursors: new Map(),
  hasMore: false,
  loadMore: () => undefined
}

export function useAutomationRunsDashboard({
  enabled,
  rows,
  context,
  legacyTarget,
  authorityForRow,
  reloadToken
}: {
  enabled: boolean
  rows: readonly AutomationListRow[]
  context: AutomationDispatchContext
  legacyTarget: (row: AutomationListRow) => AutomationHostTarget | null
  authorityForRow: (row: AutomationListRow) => AutomationAuthorityRef
  reloadToken: number
}): DashboardState {
  const inputRef = useRef({ rows, context, legacyTarget, authorityForRow })
  useEffect(() => {
    inputRef.current = { rows, context, legacyTarget, authorityForRow }
  }, [authorityForRow, context, legacyTarget, rows])
  // Key the full request: pairing revisions and uncaptured fallback-target changes invalidate existing entries/cursors.
  const queryKey = useMemo(
    () =>
      rows
        .map((row) =>
          [
            row.key,
            row.automation.updatedAt,
            capturedAutomationOwnerKey(capturedAutomationOwner(context.capturedOwners, row.key)),
            ownerKey({ authority: authorityForRow(row), selector: { kind: 'self' } }),
            getAutomationHostTargetKey(legacyTarget(row) ?? { kind: 'local' })
          ].join(':')
        )
        .join('|'),
    [authorityForRow, context.capturedOwners, legacyTarget, rows]
  )
  const [state, setState] = useState<DashboardState>(EMPTY_STATE)
  const stateRef = useLatestRef(state)
  const [loadMoreToken, setLoadMoreToken] = useState(0)
  const [updates, setUpdates] = useState(0)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let scheduled: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = subscribeAutomationHostInvalidation(({ reason, authority }) => {
      if (reason !== 'run' || scheduled !== undefined) {
        return
      }
      const current = inputRef.current
      if (
        !current.rows.some((row) => {
          const host = current.authorityForRow(row)
          return authority.kind === 'desktop'
            ? host.kind === 'desktop'
            : host.kind === 'runtime' && host.environmentId === authority.environmentId
        })
      ) {
        return
      }
      scheduled = setTimeout(() => {
        scheduled = undefined
        setUpdates((value) => value + 1)
      }, 250)
    })
    return () => {
      clearTimeout(scheduled)
      unsubscribe()
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) {
      return
    }
    const now = Date.now()
    let next = Number.POSITIVE_INFINITY
    for (const entry of state.entries) {
      const expiresAt = entry.run.workflowSummary?.decision?.expiresAt
      if (expiresAt !== undefined && expiresAt > now) {
        next = Math.min(next, expiresAt)
      }
    }
    if (Number.isFinite(next)) {
      const timer = setTimeout(() => setUpdates((value) => value + 1), next - now)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [enabled, state.entries])
  const loadMore = useCallback(() => setLoadMoreToken((token) => token + 1), [])
  // Clear disabled-session generations so re-entry never reuses old load-more cursors.
  const generationRef = useRef<{
    queryKey: string
    reloadToken: number
    loadMoreToken: number
    updates: number
  } | null>(null)

  useEffect(() => {
    if (!enabled) {
      generationRef.current = null
      return
    }
    const input = inputRef.current
    let cancelled = false
    const previous = generationRef.current
    const loadingMore =
      previous !== null &&
      previous.queryKey === queryKey &&
      previous.reloadToken === reloadToken &&
      previous.updates === updates &&
      previous.loadMoreToken !== loadMoreToken &&
      stateRef.current.entries.length > 0
    generationRef.current = { queryKey, reloadToken, loadMoreToken, updates }
    const runsByRowKey = new Map<string, AutomationRunsDashboardRun[]>()
    if (loadingMore) {
      for (const entry of stateRef.current.entries) {
        const current = runsByRowKey.get(entry.row.key) ?? []
        current.push(entry.run)
        runsByRowKey.set(entry.row.key, current)
      }
    }
    const nextCursors = new Map<string, string>()
    setState((current) =>
      loadingMore || previous?.queryKey === queryKey
        ? { ...current, loading: true }
        : { ...EMPTY_STATE, loading: true, loadMore }
    )
    const failures: AutomationRunsDashboardFailure[] = loadingMore
      ? [...stateRef.current.failures]
      : []
    let nextIndex = 0
    const fetchNext = async (): Promise<void> => {
      while (!cancelled && nextIndex < input.rows.length) {
        const row = input.rows[nextIndex++]
        const cursor = loadingMore ? stateRef.current.nextCursors.get(row.key) : undefined
        if (loadingMore && !cursor) {
          continue
        }
        const result = await dispatchAutomationRunHistoryPage(
          input.context,
          { rowKey: row.key, automationId: row.automation.id },
          { limit: RUNS_PAGE_SIZE, omitOutput: true, ...(cursor ? { cursor } : {}) },
          async () => ({
            runs: await listAutomationRunsForTarget(
              input.legacyTarget(row) ?? { kind: 'local' },
              row.automation.id
            ),
            nextCursor: null
          }),
          input.authorityForRow(row)
        )
        if (result.ok) {
          const current = runsByRowKey.get(row.key) ?? []
          const seen = new Set(current.map((run) => run.id))
          runsByRowKey.set(row.key, [
            ...current,
            ...result.value.runs
              .filter((run) => !seen.has(run.id))
              .map(projectAutomationRunsDashboardRun)
          ])
          if (result.value.nextCursor) {
            nextCursors.set(row.key, result.value.nextCursor)
          }
        } else {
          // Retain cursors on failed pages so remaining history stays reachable through Load more.
          if (cursor) {
            nextCursors.set(row.key, cursor)
          }
          failures.push({ row, scope: getAutomationRunsScope(row), notice: result.notice })
        }
      }
    }
    void Promise.all(
      Array.from({ length: Math.min(FETCH_CONCURRENCY, input.rows.length) }, fetchNext)
    ).then(() => {
      if (!cancelled) {
        setState({
          entries: buildAutomationRunsDashboardEntries(input.rows, runsByRowKey),
          failures,
          loading: false,
          nextCursors,
          hasMore: nextCursors.size > 0,
          loadMore
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [enabled, loadMore, loadMoreToken, queryKey, reloadToken, updates])

  const currentEntries = useMemo(() => {
    const runsByRowKey = new Map<string, AutomationRunsDashboardRun[]>()
    for (const entry of state.entries) {
      const runs = runsByRowKey.get(entry.row.key) ?? []
      runs.push(entry.run)
      runsByRowKey.set(entry.row.key, runs)
    }
    return buildAutomationRunsDashboardEntries(rows, runsByRowKey)
  }, [rows, state.entries])
  const currentFailures = useMemo(() => {
    const rowsByKey = new Map(rows.map((row) => [row.key, row]))
    return state.failures.map((failure) => ({
      ...failure,
      row: rowsByKey.get(failure.row.key) ?? failure.row
    }))
  }, [rows, state.failures])
  return enabled
    ? { ...state, entries: currentEntries, failures: currentFailures, loadMore }
    : { ...EMPTY_STATE, loadMore }
}

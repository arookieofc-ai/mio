import {
  contextUsageRowGroup,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import { buildTreemapLayout } from '../../status-bar/workspace-storage/overview/workspace-space-layout'

export type NativeChatContextMapTile = {
  key: string
  kind: 'category' | 'used' | 'unaccounted' | 'free'
  /** Canonical category id when recognized, used to match category colors across List and Map. */
  id?: string
  /** Null for tiles the provider did not name. */
  name: string | null
  tokens: number
  /** Share of the provider's window, one decimal, as the list view shows it. */
  percentage: number
  /** Percent coordinates in the map, 0-100. */
  x: number
  y: number
  width: number
  height: number
}

export type NativeChatContextMapDeferred = {
  key: string
  id?: string
  name: string
  tokens: number
  /** Share of the deferred total, so the strip fills 0-100. */
  width: number
  /** Share of the provider's window. */
  percentage: number
}

export type NativeChatContextMapLayout = {
  tiles: readonly NativeChatContextMapTile[]
  deferred: readonly NativeChatContextMapDeferred[]
  countedTokens: number
  deferredTokens: number
  freeTokens: number
  totalTokens: number
}

type WeightedRow = {
  key: string
  kind: NativeChatContextMapTile['kind']
  id?: string
  name: string | null
  tokens: number
}

const MAP_SIZE = 100

function safeTokens(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function percentageOfWindow(tokens: number, windowTokens: number): number {
  return windowTokens > 0 ? Math.round((tokens / windowTokens) * 1000) / 10 : 0
}

function sumTokens(rows: readonly WeightedRow[]): number {
  return rows.reduce((sum, row) => sum + row.tokens, 0)
}

function deferredRows(
  usage: NativeChatContextUsageSummary,
  deferredTokens: number
): NativeChatContextMapDeferred[] {
  return keyContextUsageRows(usage.rows)
    .filter(({ row }) => row.deferred === true && safeTokens(row.tokens) > 0)
    .map(({ key, row }) => {
      const tokens = safeTokens(row.tokens)
      return {
        key,
        ...(row.id ? { id: row.id } : {}),
        name: row.name,
        tokens,
        width: deferredTokens > 0 ? (tokens / deferredTokens) * MAP_SIZE : 0,
        percentage: percentageOfWindow(tokens, usage.windowTokens)
      }
    })
}

/**
 * Lay out counted categories, any used tokens they do not itemize, and the window they leave
 * free. Deferred rows never enter the used total, so they stay a separate strip.
 */
export function nativeChatContextMapLayout(
  usage: NativeChatContextUsageSummary
): NativeChatContextMapLayout {
  const windowTokens = safeTokens(usage.windowTokens)
  const usedTokens = safeTokens(usage.usedTokens)
  const counted = keyContextUsageRows(usage.rows)
    .filter(
      ({ row }) =>
        !row.deferred && contextUsageRowGroup(row) !== 'free' && safeTokens(row.tokens) > 0
    )
    .map(({ key, row }): WeightedRow => ({
      key,
      kind: 'category',
      ...(row.id ? { id: row.id } : {}),
      name: row.name,
      tokens: safeTokens(row.tokens)
    }))
  const countedTokens = sumTokens(counted)
  const unaccounted = Math.max(0, usedTokens - countedTokens)
  const freeTokens = Math.max(0, windowTokens - Math.max(usedTokens, countedTokens))
  const rows: WeightedRow[] = [
    ...counted,
    ...(unaccounted > 0
      ? [
          {
            key: 'used:unaccounted',
            kind: countedTokens > 0 ? ('unaccounted' as const) : ('used' as const),
            name: null,
            tokens: unaccounted
          }
        ]
      : []),
    ...(freeTokens > 0
      ? [{ key: 'free:window', kind: 'free' as const, name: null, tokens: freeTokens }]
      : [])
  ]

  const rowByKey = new Map(rows.map((row) => [row.key, row]))
  const tiles = buildTreemapLayout(
    rows.map((row) => ({ id: row.key, label: row.key, sizeBytes: row.tokens }))
  ).flatMap((rect) => {
    const row = rowByKey.get(rect.id)
    if (!row) {
      return []
    }
    return [
      {
        key: row.key,
        kind: row.kind,
        ...(row.id ? { id: row.id } : {}),
        name: row.name,
        tokens: row.tokens,
        percentage: percentageOfWindow(row.tokens, windowTokens),
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height
      }
    ]
  })
  const deferredTokenTotal = usage.rows.reduce(
    (sum, row) => sum + (row.deferred ? safeTokens(row.tokens) : 0),
    0
  )
  return {
    tiles,
    deferred: deferredRows(usage, deferredTokenTotal),
    countedTokens,
    deferredTokens: deferredTokenTotal,
    freeTokens,
    totalTokens: sumTokens(rows)
  }
}

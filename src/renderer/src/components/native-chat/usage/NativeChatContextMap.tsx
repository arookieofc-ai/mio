import { useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  CONTEXT_USAGE_RESERVED_FILL,
  contextUsageCategoryColor,
  contextUsageCategoryLabel
} from './context-usage-categories'
import type {
  NativeChatContextMapLayout,
  NativeChatContextMapTile
} from './native-chat-context-map-model'

type MapTileLabel = {
  name: string
  detail: string
}

const CATEGORY_VARS = [
  'var(--chart-1)',
  'var(--chart-3)',
  'var(--chart-2)',
  'var(--chart-4)'
] as const

const CATEGORY_DOT_CLASSES = ['bg-chart-1', 'bg-chart-3', 'bg-chart-2', 'bg-chart-4'] as const

type TileAppearance = {
  hue: string
  dotClass: string
}

function tileAppearances(tiles: readonly NativeChatContextMapTile[]): Map<string, TileAppearance> {
  const result = new Map<string, TileAppearance>()
  let categoryIndex = 0
  for (const tile of tiles) {
    if (tile.kind === 'category') {
      const color = contextUsageCategoryColor(tile.id)
      if (color) {
        result.set(tile.key, color)
      } else if (tile.id === 'autocompact_buffer' || tile.id === 'compact_buffer') {
        result.set(tile.key, {
          hue: 'var(--popover-foreground)',
          dotClass: CONTEXT_USAGE_RESERVED_FILL
        })
      } else {
        const slot = categoryIndex % CATEGORY_VARS.length
        categoryIndex += 1
        result.set(tile.key, {
          hue: CATEGORY_VARS[slot],
          dotClass: CATEGORY_DOT_CLASSES[slot]
        })
      }
    } else if (tile.kind === 'used') {
      result.set(tile.key, {
        hue: 'var(--chart-1)',
        dotClass: 'bg-chart-1'
      })
    } else if (tile.kind === 'unaccounted') {
      result.set(tile.key, {
        hue: 'var(--muted-foreground)',
        dotClass: 'bg-muted-foreground'
      })
    } else {
      result.set(tile.key, {
        hue: 'transparent',
        dotClass: 'border border-dashed border-border bg-transparent'
      })
    }
  }
  return result
}

function tileLabel(
  tile: NativeChatContextMapTile,
  layout: NativeChatContextMapLayout,
  t: ReturnType<typeof useTranslate>
): MapTileLabel {
  if (tile.kind === 'free') {
    return {
      name: t('components.native-chat.contextUsage.mapFree', 'Free space'),
      detail: t(
        'components.native-chat.contextUsage.mapFreeDetail',
        'Room left in this model’s context window.'
      )
    }
  }
  if (tile.name !== null) {
    return {
      name: contextUsageCategoryLabel({ id: tile.id, name: tile.name }, t),
      detail: t(
        'components.native-chat.contextUsage.mapCountedDetail',
        'Counted by the provider’s context report.'
      )
    }
  }
  return tile.kind === 'unaccounted'
    ? {
        name: t('components.native-chat.contextUsage.mapUnaccounted', 'Other used tokens'),
        detail: t(
          'components.native-chat.contextUsage.mapUnaccountedDetail',
          'Used by the report without a named category.'
        )
      }
    : {
        name: t('components.native-chat.contextUsage.mapEstimated', 'Used context'),
        detail:
          layout.countedTokens > 0
            ? t(
                'components.native-chat.contextUsage.mapEstimatedDetail',
                'Used tokens without a provider breakdown.'
              )
            : t(
                'components.native-chat.contextUsage.estimated',
                'Estimated from the last response.'
              )
      }
}

function percentText(percentage: number): string {
  return percentage < 0.1 && percentage > 0 ? '<0.1%' : `${percentage}%`
}

/** A category map over the window: counted rows fill it, and free space stays visibly empty. */
export function NativeChatContextMap({
  layout,
  usagePercentage
}: {
  layout: NativeChatContextMapLayout
  usagePercentage: number
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [inspectedKey, setInspectedKey] = useState<string | null>(null)
  const tiles = layout.tiles
  const fallbackKey =
    tiles.find((tile) => tile.kind === 'category')?.key ??
    tiles.find((tile) => tile.kind !== 'free')?.key ??
    tiles[0]?.key
  const inspected =
    tiles.find((tile) => tile.key === inspectedKey) ??
    tiles.find((tile) => tile.key === fallbackKey)
  const inspectedLabel = inspected ? tileLabel(inspected, layout, t) : null
  const inspectedTokens = inspected
    ? new Intl.NumberFormat(intlLocale).format(inspected.tokens)
    : ''
  const mapName = t(
    'components.native-chat.contextUsage.mapLabel',
    'Context map, {{percent}}% used',
    { percent: String(usagePercentage) }
  )
  const usedKind = tiles.some((tile) => tile.kind === 'category')
    ? 'counted'
    : tiles.some((tile) => tile.kind === 'used' || tile.kind === 'unaccounted')
      ? 'used'
      : null
  const appearances = tileAppearances(tiles)
  const inspectedAppearance = inspected ? appearances.get(inspected.key) : undefined
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 text-2xs text-muted-foreground">
        {usedKind ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-sm border border-chart-1/50 bg-chart-1/25"
            />
            {usedKind === 'counted'
              ? t('components.native-chat.contextUsage.mapCounted', 'Counted')
              : t('components.native-chat.contextUsage.mapEstimated', 'Used context')}
          </span>
        ) : null}
        {layout.freeTokens > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-sm border border-dashed border-border" />
            {t('components.native-chat.contextUsage.mapFree', 'Free space')}
          </span>
        ) : null}
      </div>
      {tiles.length > 0 ? (
        <div
          role="group"
          aria-label={mapName}
          className="relative h-40 overflow-hidden rounded-md border border-border/50 bg-background"
        >
          {tiles.map((tile) => {
            const label = tileLabel(tile, layout, t)
            const active = inspected?.key === tile.key
            const showsName = tile.width >= 20 && tile.height >= 14
            const showsPercentage = tile.width >= 12 && tile.height >= 8
            const appearance = appearances.get(tile.key)
            const mixStrength = tile.kind === 'unaccounted' ? (active ? 20 : 12) : active ? 24 : 16
            return (
              <button
                key={tile.key}
                type="button"
                data-context-map-tile={tile.kind}
                aria-label={t(
                  'components.native-chat.contextUsage.mapTileAria',
                  '{{name}}: {{tokens}} tokens, {{percent}} of the window',
                  {
                    name: label.name,
                    tokens: new Intl.NumberFormat(intlLocale).format(tile.tokens),
                    percent: percentText(tile.percentage)
                  }
                )}
                aria-pressed={active}
                onPointerEnter={() => setInspectedKey(tile.key)}
                onFocus={() => setInspectedKey(tile.key)}
                onClick={() => setInspectedKey(tile.key)}
                style={{
                  left: `${tile.x}%`,
                  top: `${tile.y}%`,
                  width: `${tile.width}%`,
                  height: `${tile.height}%`,
                  ...(tile.kind !== 'free' && appearance
                    ? {
                        backgroundColor: `color-mix(in srgb, ${appearance.hue} ${mixStrength}%, var(--card))`
                      }
                    : undefined)
                }}
                className={cn(
                  'absolute flex flex-col justify-between overflow-hidden border border-background p-1 text-left text-2xs outline-none transition-colors motion-reduce:transition-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  tile.kind === 'free'
                    ? 'border-dashed border-border/60 bg-muted/20 text-muted-foreground'
                    : 'text-foreground',
                  active && 'z-10 ring-2 ring-inset ring-ring'
                )}
              >
                <span className={cn('truncate font-medium', !showsName && 'sr-only')}>
                  {label.name}
                </span>
                <span
                  className={cn(
                    'tabular-nums text-muted-foreground',
                    tile.kind !== 'free' && 'text-foreground',
                    !showsPercentage && 'sr-only'
                  )}
                >
                  {percentText(tile.percentage)}
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
      {inspected && inspectedLabel ? (
        <div className="min-w-0 text-xs" aria-live="polite">
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              {inspectedAppearance ? (
                <span
                  aria-hidden
                  className={cn('size-2 shrink-0 rounded-xs', inspectedAppearance.dotClass)}
                />
              ) : null}
              <span className="min-w-0 break-words">{inspectedLabel.name}</span>
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {inspectedTokens} · {percentText(inspected.percentage)}
            </span>
          </div>
          <p className="mt-0.5 break-words text-2xs text-muted-foreground">
            {inspectedLabel.detail}
          </p>
        </div>
      ) : null}
      {layout.tiles.length === 0 && layout.deferred.length === 0 ? (
        <p className="text-2xs text-muted-foreground">
          {t(
            'components.native-chat.contextUsage.mapUnavailable',
            'No breakdown is available yet.'
          )}
        </p>
      ) : null}
      {layout.deferred.length > 0 ? (
        <div>
          <div className="flex items-baseline justify-between gap-3 text-2xs text-muted-foreground">
            <span>
              {t(
                'components.native-chat.contextUsage.deferredNote',
                'Loaded on demand. Not counted in the used total.'
              )}
            </span>
            <span className="shrink-0 tabular-nums">
              {formatContextTokenCount(layout.deferredTokens)}
            </span>
          </div>
          <div aria-hidden className="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full">
            {layout.deferred.map((row) => (
              <span
                key={row.key}
                className="h-full w-full bg-chart-4/45"
                style={{ flex: `${row.width} 1 0%` }}
              />
            ))}
          </div>
          <p className="mt-1.5 break-words text-2xs text-muted-foreground">
            {layout.deferred.map((row) => contextUsageCategoryLabel(row, t)).join(' · ')}
          </p>
        </div>
      ) : null}
    </div>
  )
}

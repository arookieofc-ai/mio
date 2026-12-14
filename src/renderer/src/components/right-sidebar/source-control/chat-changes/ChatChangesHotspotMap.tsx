import { useId, useMemo, useState } from 'react'
import { ChevronRight, Flame } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { requestChatDiffReveal } from '@/store/native-chat/chat-turn-diffs-focus'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import type { NativeChatDiffTarget } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { DiffLineCounts } from '../listing/diff-line-counts'
import {
  buildChatChangesHotspots,
  type ChatChangesHotspotMetric,
  type ChatChangesHotspotTile
} from './chat-changes-hotspot-model'

function revealHotspot(tile: ChatChangesHotspotTile, tabId: string | null): void {
  if (!tabId) {
    return
  }
  requestChatDiffReveal(tabId, tile.target, tile.turnKey)
}

function tileShade(proportion: number): string {
  return `color-mix(in srgb, var(--chart-1) ${8 + Math.round(proportion * 18)}%, var(--card))`
}

type HotspotLabelValues = { file: string; added: number; removed: number; turns: number }

const hotspotTileLabel = (t: Translate, values: HotspotLabelValues): string =>
  t(
    'components.rightSidebar.chatChanges.hotspotTileLabel',
    '{{file}}, added {{added}} lines, removed {{removed}} lines, turns touched {{turns}}',
    values
  )

const hotspotTitle = (t: Translate): string =>
  t(
    'components.rightSidebar.chatChanges.hotspotTitle',
    'Changed-file hotspots · area = touch volume'
  )

function HotspotListRow({
  tile,
  canOpen,
  onReveal
}: {
  tile: ChatChangesHotspotTile
  canOpen: boolean
  onReveal: (tile: ChatChangesHotspotTile) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={() => onReveal(tile)}
      title={tile.relativePath}
      aria-label={hotspotTileLabel(t, {
        file: tile.relativePath,
        added: tile.added,
        removed: tile.removed,
        turns: tile.turnCount
      })}
      className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent motion-reduce:transition-none"
    >
      <span className="min-w-0 flex-1 truncate text-2xs">
        <span className="font-medium text-foreground">{tile.fileName}</span>
        {tile.dirPath ? (
          <span className="ml-1.5 hidden text-3xs text-muted-foreground @[18rem]:inline">
            {tile.dirPath}
          </span>
        ) : null}
      </span>
      <span className="hidden shrink-0 text-3xs tabular-nums text-muted-foreground @[18rem]:inline">
        {t('components.rightSidebar.chatChanges.hotspotTurns', '{{count}} turns', {
          count: tile.turnCount,
          defaultValue_one: '{{count}} turn'
        })}
      </span>
      <DiffLineCounts added={tile.added} removed={tile.removed} />
    </button>
  )
}

function HotspotTile({
  tile,
  canOpen,
  onReveal
}: {
  tile: ChatChangesHotspotTile
  canOpen: boolean
  onReveal: (tile: ChatChangesHotspotTile) => void
}): React.JSX.Element {
  const t = useTranslate()
  const showName = tile.width >= 14 && tile.height >= 16
  const showCounts = tile.width >= 22 && tile.height >= 30
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={() => onReveal(tile)}
      title={tile.relativePath}
      aria-label={hotspotTileLabel(t, {
        file: tile.relativePath,
        added: tile.added,
        removed: tile.removed,
        turns: tile.turnCount
      })}
      style={{
        left: `${tile.x}%`,
        top: `${tile.y}%`,
        width: `${tile.width}%`,
        height: `${tile.height}%`,
        backgroundColor: tileShade(tile.proportion)
      }}
      className="group absolute cursor-pointer overflow-hidden border border-background/80 p-1.5 text-left transition-[filter,box-shadow] hover:z-10 hover:brightness-105 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none disabled:cursor-default"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        {showName ? (
          <span className="min-w-0 truncate text-2xs font-medium text-foreground">
            {tile.fileName}
          </span>
        ) : null}
        {showCounts ? <DiffLineCounts added={tile.added} removed={tile.removed} /> : null}
      </span>
      {/* Keep the exact counts reachable on hover/focus without decoding the shade. */}
      {!showCounts ? (
        <span className="pointer-events-none absolute inset-x-1 bottom-1 hidden min-w-0 items-center gap-1 rounded-sm bg-background/90 px-1 py-0.5 text-3xs shadow-xs group-hover:flex group-focus-visible:flex">
          <span className="min-w-0 truncate">{tile.fileName}</span>
          <DiffLineCounts added={tile.added} removed={tile.removed} />
        </span>
      ) : null}
    </button>
  )
}

export function ChatChangesHotspotMap({
  record,
  filterQuery,
  rootPath,
  tabId,
  canOpen,
  onReveal,
  defaultOpen = false
}: {
  record: Pick<ChatTurnDiffSessionRecord, 'turnOrder' | 'turnDiffs' | 'fileLinkContext'>
  filterQuery: string
  rootPath: string | null
  tabId: string | null
  canOpen: boolean
  onReveal?: (target: NativeChatDiffTarget, turnKey: string) => void
  defaultOpen?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const contentId = useId()
  const [open, setOpen] = useState(defaultOpen)
  const [metric, setMetric] = useState<ChatChangesHotspotMetric>('churn')
  const hotspots = useMemo(
    () => buildChatChangesHotspots({ record, filterQuery, rootPath, metric }),
    [filterQuery, metric, record, rootPath]
  )
  if (hotspots.tiles.length === 0) {
    return null
  }

  const reveal = (tile: ChatChangesHotspotTile): void => {
    if (onReveal) {
      onReveal(tile.target, tile.turnKey)
    } else {
      revealHotspot(tile, tabId)
    }
  }

  return (
    <section
      className="@container shrink-0 border-b border-border/60"
      data-testid="chat-hotspot-map"
    >
      <div className="flex min-w-0 items-center gap-1 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={contentId}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
              open && 'rotate-90'
            )}
          />
          <Flame aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span
            className="min-w-0 truncate text-2xs font-medium text-muted-foreground"
            title={hotspotTitle(t)}
          >
            {hotspotTitle(t)}
          </span>
          <span className="hidden shrink-0 text-3xs tabular-nums text-muted-foreground @[18rem]:inline">
            {t('components.rightSidebar.chatChanges.hotspotFiles', '{{count}} files', {
              count: hotspots.totalFiles,
              defaultValue_one: '{{count}} file'
            })}
          </span>
          <DiffLineCounts added={hotspots.totalAdded} removed={hotspots.totalRemoved} size="xs" />
        </button>
      </div>
      <div id={contentId} hidden={!open}>
        {open ? (
          <div className="flex flex-col gap-1.5 px-3 pb-2">
            <div className="flex min-w-0 items-center gap-1">
              <SegmentedControl
                value={metric}
                ariaLabel={t(
                  'components.rightSidebar.chatChanges.hotspotMetricLabel',
                  'Hotspot size'
                )}
                selectionMode="toggleable"
                size="xs"
                onValueChange={setMetric}
                options={(['churn', 'turns'] as const).map((item) => ({
                  value: item,
                  label:
                    item === 'churn'
                      ? t('components.rightSidebar.chatChanges.hotspotByChurn', 'Line churn')
                      : t('components.rightSidebar.chatChanges.hotspotByTurns', 'Turn touches')
                }))}
              />
              <span className="ml-auto hidden shrink-0 text-3xs tabular-nums text-muted-foreground @[18rem]:inline">
                {metric === 'churn'
                  ? t(
                      'components.rightSidebar.chatChanges.hotspotChurnTotal',
                      '{{count}} changed lines',
                      {
                        count: hotspots.totalAdded + hotspots.totalRemoved,
                        defaultValue_one: '{{count}} changed line'
                      }
                    )
                  : t(
                      'components.rightSidebar.chatChanges.hotspotTouchTotal',
                      '{{count}} file touches',
                      { count: hotspots.totalTouches, defaultValue_one: '{{count}} file touch' }
                    )}
              </span>
            </div>

            <div className="hidden @[14rem]:block">
              <div className="relative h-32 overflow-hidden rounded-md bg-muted/25">
                {hotspots.tiles.map((tile) => (
                  <HotspotTile key={tile.key} tile={tile} canOpen={canOpen} onReveal={reveal} />
                ))}
              </div>
            </div>
            <div className="@[14rem]:hidden divide-y divide-border/50 rounded-md bg-muted/20">
              {hotspots.tiles.map((tile) => (
                <div key={tile.key}>
                  <HotspotListRow tile={tile} canOpen={canOpen} onReveal={reveal} />
                </div>
              ))}
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2 text-3xs text-muted-foreground">
              <span className="min-w-0 truncate tabular-nums">
                {t('components.rightSidebar.chatChanges.hotspotTiles', '{{count}} tiles', {
                  count: hotspots.tiles.length,
                  defaultValue_one: '{{count}} tile'
                })}
                {hotspots.omittedFiles > 0
                  ? ` · ${t(
                      'components.rightSidebar.chatChanges.hotspotOmitted',
                      '{{count}} smaller omitted',
                      {
                        count: hotspots.omittedFiles,
                        defaultValue_one: '{{count}} smaller omitted'
                      }
                    )}`
                  : ''}
              </span>
              {canOpen ? (
                <span className="shrink-0">
                  {t(
                    'components.rightSidebar.chatChanges.hotspotReveal',
                    'Select to reveal in chat'
                  )}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}

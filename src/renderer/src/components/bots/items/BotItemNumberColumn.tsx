import { formatBotItemNumber, type BotItem } from '../../../../../shared/bots/bot-items'
import type { BotSearchRange } from '../../../../../shared/bots/bot-sidebar-search'
import { BotSearchMarkedText } from '../BotSearchResultRow'

export function botItemNumberColumnStyle(
  items: readonly BotItem[]
): React.CSSProperties & { '--bot-item-number-chars': number } {
  return {
    '--bot-item-number-chars': items.reduce(
      (widest, item) => Math.max(widest, formatBotItemNumber(item.number).length),
      0
    )
  }
}

/** An item's muted `#35` before a row's title, as wide as the Items list's widest number (`--bot-item-number-chars`). */
export function BotItemNumberColumn({
  number,
  ranges
}: {
  number: number
  ranges?: readonly BotSearchRange[]
}): React.JSX.Element {
  const formatted = formatBotItemNumber(number)
  return (
    <span className="min-w-[calc(var(--bot-item-number-chars,3)*1ch+0.375rem)] shrink-0 pr-1.5 text-[13px] leading-5 tabular-nums text-muted-foreground">
      {ranges && ranges.length > 0 ? (
        <BotSearchMarkedText text={formatted} ranges={ranges} />
      ) : (
        formatted
      )}
    </span>
  )
}

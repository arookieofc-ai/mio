import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

export function useCodePopoverPanel(onClose: () => void) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !panelRef.current?.contains(event.target)) {
        onClose()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [onClose])
  return panelRef
}

type CodeNavigationPickerProps<Item> = {
  panel: {
    'aria-label': string
    'data-code-navigation-chooser'?: 'true'
    'data-code-outline-popover'?: 'true'
    className: string
    style?: CSSProperties
  }
  header: ReactNode
  filterClassName: string
  filterPlaceholder: string
  listClassName: string
  emptyMessage: string
  items: readonly Item[]
  matches: (item: Item, needle: string) => boolean
  onClose: () => void
  onPick: (item: Item) => void
  renderItem: (
    item: Item,
    selected: boolean,
    events: { onClick: () => void; onMouseEnter: () => void }
  ) => ReactNode
}

export function CodeNavigationPicker<Item>(
  props: CodeNavigationPickerProps<Item>
): React.JSX.Element {
  const { items, matches, onClose, onPick, renderItem } = props
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle ? items.filter((item) => matches(item, needle)) : items
  }, [items, matches, query])
  const lastIndex = Math.max(0, filtered.length - 1)
  const activeIndex = Math.min(selectedIndex, lastIndex)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])
  const panelRef = useCodePopoverPanel(onClose)

  return (
    <div
      ref={panelRef}
      role="dialog"
      {...props.panel}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === 'ArrowDown') {
          event.preventDefault()
          setSelectedIndex((index) => Math.min(index + 1, lastIndex))
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          setSelectedIndex((index) => Math.max(0, index - 1))
        } else if (event.key === 'Enter' && filtered[activeIndex]) {
          event.preventDefault()
          onPick(filtered[activeIndex])
        }
      }}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        {props.header}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('auto.components.editor.codeIntelligence.close', 'Close')}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className={props.filterClassName}>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelectedIndex(0)
          }}
          placeholder={props.filterPlaceholder}
          className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      <div className={props.listClassName}>
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-muted-foreground">
            {props.emptyMessage}
          </div>
        ) : (
          filtered.map((item, index) =>
            renderItem(item, index === activeIndex, {
              onClick: () => onPick(item),
              onMouseEnter: () => setSelectedIndex(index)
            })
          )
        )}
      </div>
    </div>
  )
}

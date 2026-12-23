import { SquareTerminal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

type PaneHeaderTitleProps = {
  paneId: number
  title?: string
  onStartRename: (paneId: number) => void
  onBeginPaneDrag?: (paneId: number, handle: HTMLElement, event: PointerEvent) => void
}

export function PaneHeaderTitle({
  paneId,
  title,
  onStartRename,
  onBeginPaneDrag
}: PaneHeaderTitleProps): React.JSX.Element {
  const t = useTranslate()
  const startDrag = (event: React.PointerEvent<HTMLElement>) =>
    onBeginPaneDrag?.(paneId, event.currentTarget, event.nativeEvent)

  return (
    <>
      {onBeginPaneDrag && (
        <span
          aria-hidden="true"
          className="pointer-events-auto mr-1 flex shrink-0 cursor-grab items-center self-stretch active:cursor-grabbing"
          onPointerDown={startDrag}
        >
          <SquareTerminal className="size-3.5" />
        </span>
      )}
      {title ? (
        <button
          type="button"
          className="pane-title-text"
          onClick={() => onStartRename(paneId)}
          aria-label={t(
            'auto.components.terminal.pane.TerminalPane.cc5a2dc706',
            'Edit pane title: {{value0}}',
            { value0: title }
          )}
        >
          {title}
        </button>
      ) : null}
      {onBeginPaneDrag && title && (
        <div className="pane-title-drag-handle" aria-hidden="true" onPointerDown={startDrag} />
      )}
    </>
  )
}

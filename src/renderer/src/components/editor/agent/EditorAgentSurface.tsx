import { useTranslate } from '@/i18n/use-translate'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ChevronDown, MessageSquarePlus, WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { editorShortcutMatches } from '../commands/editor-shortcuts'
import {
  EDITOR_AGENT_INSTRUCTIONS,
  editorAgentLabels,
  runEditorAgentAction,
  type EditorAgentAction
} from './editor-agent-actions'
import {
  currentSourceFile,
  useEditorAgentViews,
  type EditorAgentSource
} from './editor-agent-source'

const InlineEditor = lazy(() => import('./InlineEditor'))

export function EditorAgentSurface({ viewId }: { viewId: string }) {
  const source = useEditorAgentViews((state) => state.views.get(viewId))
  const inline = useEditorAgentViews((state) =>
    state.inline?.source.viewId === viewId ? state.inline : undefined
  )
  if (inline) {
    return (
      <Suspense fallback={null}>
        <InlineEditor key={inline.revision} snapshot={inline} />
      </Suspense>
    )
  }
  return source ? <EditorSelectionToolbar source={source} /> : null
}

function EditorSelectionToolbar({ source }: { source: EditorAgentSource }) {
  const { view } = source
  const ref = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null)
  const [expanded, setExpanded] = useState(false)
  const labels = editorAgentLabels(useTranslate())
  const addKey = useShortcutLabel('editor.addToChat')
  const editKey = useShortcutLabel('editor.inlineEdit')
  useEffect(() => {
    let frame = 0
    function dismiss() {
      cancelAnimationFrame(frame)
      setExpanded(false)
      setAnchor(null)
    }
    function settle() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const { head, empty, from, to } = view.state.selection.main
        if (empty || !view.hasFocus || view.composing || !currentSourceFile(source)) {
          dismiss()
          return
        }
        const rect = view.coordsAtPos(head)
        const bounds = view.dom.getBoundingClientRect()
        if (!rect || rect.top < bounds.top || rect.bottom > bounds.bottom) {
          dismiss()
          return
        }
        const first = view.coordsAtPos(from)
        const last = view.coordsAtPos(to)
        const above = (first?.top ?? rect.top) - bounds.top - 40
        const below = (last?.bottom ?? rect.bottom) - bounds.top + 6
        const top =
          above >= 0
            ? above
            : below + 36 <= bounds.height
              ? below
              : Math.max(0, Math.min(bounds.height - 36, rect.top - bounds.top - 40))
        setAnchor({ left: Math.max(4, rect.left - bounds.left), top })
      })
    }
    function handleKey(event: KeyboardEvent) {
      dismiss()
      if (event.isComposing || view.composing || event.repeat || event.defaultPrevented) {
        return
      }
      const action = editorShortcutMatches('editor.addToChat', event)
        ? 'add'
        : editorShortcutMatches('editor.inlineEdit', event)
          ? 'inline'
          : null
      if (action) {
        event.preventDefault()
        event.stopPropagation()
        runEditorAgentAction(source, action)
      }
    }
    function handleKeyUp(event: KeyboardEvent) {
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        (event.shiftKey || event.key === 'Shift')
      ) {
        settle()
      }
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && !expanded) {
        dismiss()
      }
    }
    const blur = () => {
      frame = requestAnimationFrame(() => {
        if (!expanded && !ref.current?.contains(document.activeElement) && !view.hasFocus) {
          dismiss()
        }
      })
    }
    view.contentDOM.addEventListener('blur', blur)
    view.contentDOM.addEventListener('keydown', handleKey, true)
    view.contentDOM.addEventListener('keyup', handleKeyUp)
    view.contentDOM.addEventListener('pointerup', settle)
    view.contentDOM.addEventListener('contextmenu', dismiss)
    view.scrollDOM.addEventListener('scroll', dismiss)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', dismiss)
    return () => {
      cancelAnimationFrame(frame)
      view.contentDOM.removeEventListener('blur', blur)
      view.contentDOM.removeEventListener('keydown', handleKey, true)
      view.contentDOM.removeEventListener('keyup', handleKeyUp)
      view.contentDOM.removeEventListener('pointerup', settle)
      view.contentDOM.removeEventListener('contextmenu', dismiss)
      view.scrollDOM.removeEventListener('scroll', dismiss)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [source, view, expanded])
  if (!anchor) {
    return null
  }
  function invoke(action: EditorAgentAction) {
    setAnchor(null)
    setExpanded(false)
    runEditorAgentAction(source, action)
  }
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={labels.add}
      className="absolute z-20 flex w-max max-w-full items-center gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
      style={{ left: `min(${anchor.left}px, max(0px, 100% - 15rem))`, top: anchor.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button size="xs" variant="ghost" title={addKey} onClick={() => invoke('add')}>
        <MessageSquarePlus />
        {labels.add}
      </Button>
      {view.state.selection.ranges.length === 1 &&
        !view.state.readOnly &&
        !source.getContext().readOnly && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={labels.inline}
            title={`${labels.inline} ${editKey}`}
            onClick={() => invoke('inline')}
          >
            <WandSparkles />
          </Button>
        )}
      <DropdownMenu modal={false} open={expanded} onOpenChange={setExpanded}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={labels.choose}>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
          {(['choose', ...EDITOR_AGENT_INSTRUCTIONS] as const).map((action) => (
            <DropdownMenuItem key={action} onSelect={() => invoke(action)}>
              {labels[action]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

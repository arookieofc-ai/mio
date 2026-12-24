// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import { lazy, Suspense, useEffect, useState } from 'react'
import { ChevronDown, MessageSquarePlus, WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useSelectionOverlay } from './use-selection-overlay'
import { useShortcutKeyDetails, useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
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
  const [visible, setVisible] = useState(false)
  const ref = useSelectionOverlay(view, visible)
  const [expanded, setExpanded] = useState(false)
  const t = useTranslate()
  const labels = editorAgentLabels(t)
  const addKey = useShortcutLabel('editor.addToChat')
  const editKey = useShortcutLabel('editor.inlineEdit')
  const addCombo = useShortcutKeyDetails('editor.addToChat')
  const editCombo = useShortcutKeyDetails('editor.inlineEdit')
  const edit = t('editorAgent.edit', 'Edit')
  useEffect(() => {
    let frame = 0
    function dismiss() {
      cancelAnimationFrame(frame)
      setExpanded(false)
      setVisible(false)
    }
    function settle() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const { head, empty } = view.state.selection.main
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
        setVisible(true)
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
  }, [source, view, expanded, ref])
  if (!visible) {
    return null
  }
  function invoke(action: EditorAgentAction) {
    setVisible(false)
    setExpanded(false)
    runEditorAgentAction(source, action)
  }
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={labels.add}
      className="absolute z-20 flex w-max max-w-[calc(100%-0.5rem)] items-center gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-floating"
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button
        size="xs"
        variant="ghost"
        title={`${labels.add} ${addKey}`}
        aria-label={labels.add}
        onClick={() => invoke('add')}
      >
        <MessageSquarePlus />
        <span className="hidden @3xs/agent:inline">{labels.add}</span>
        {addCombo.keys.length > 0 && (
          <ShortcutKeyCombo {...addCombo} size="compact" className="hidden @md/agent:inline-flex" />
        )}
      </Button>
      {view.state.selection.ranges.length === 1 &&
        !view.state.readOnly &&
        !source.getContext().readOnly && (
          <Button
            size="xs"
            variant="ghost"
            aria-label={labels.inline}
            title={`${labels.inline} ${editKey}`}
            onClick={() => invoke('inline')}
          >
            <WandSparkles />
            <span className="hidden @3xs/agent:inline">{edit}</span>
            {editCombo.keys.length > 0 && (
              <ShortcutKeyCombo
                {...editCombo}
                size="compact"
                className="hidden @md/agent:inline-flex"
              />
            )}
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

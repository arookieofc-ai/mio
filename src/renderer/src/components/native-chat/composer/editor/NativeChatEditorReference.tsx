// @protected-copy scope=file
import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import type { Text } from '@codemirror/state'
import { lazy, Suspense, useContext, useMemo, useState, useSyncExternalStore } from 'react'
import { CodeXml, Crosshair, RefreshCw, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { NativeChatViewTabContext } from '../../pane/ownership/native-chat-view-memory'
import { createNativeChatFileLinkContextSelector } from '../../links/actions/native-chat-file-link-context'
import { stripHiddenPromptCharacters } from '../../../../../../shared/text/prompt-hidden-characters'
import {
  currentSourceFile,
  useCurrentSourceFile,
  type EditorAgentSource,
  useEditorAgentViews,
  visibleEditor
} from '../../../editor/agent/editor-agent-source'
import {
  editorExcerpt,
  editorReference,
  MAX_EDITOR_SELECTION
} from '../../../editor/agent/editor-selection'
import { NativeChatPromptPill } from './NativeChatPromptPill'
import { EDITOR_REFERENCE_NODE } from './native-chat-prompt-document-text'

const detached = () => () => {}
const loadCodePosition = () => import('../../../editor/codemirror/reveal-code-position')
const SelectionDiff = lazy(async () => ({
  default: (await import('../../../editor/agent/SelectionDiff')).SelectionDiff
}))

function useLiveReference(id: string | null) {
  const tab = useContext(NativeChatViewTabContext)
  const tabId = tab?.tabId
  const select = useMemo(() => tabId && createNativeChatFileLinkContextSelector(tabId), [tabId])
  const context = useAppStore((state) => (select ? select(state) : null))
  const source = useEditorAgentViews((state) => {
    if (id) {
      for (const view of state.views.values()) {
        if (
          view.ranges.get(id) &&
          (!tab ||
            (context?.worktreeId === view.worktreeId &&
              context.runtimeEnvironmentId === view.environmentId))
        ) {
          return view
        }
      }
    }
    return undefined
  })
  const doc = useSyncExternalStore(
    source?.ranges.subscribe ?? detached,
    () => source?.view.state.doc
  )
  const dirty = useCurrentSourceFile(source)?.isDirty
  return useMemo(() => {
    if (!source || !id || !doc || dirty === undefined) {
      return
    }
    return readLiveReference(source, id, doc, dirty)
  }, [id, source, doc, dirty])
}

function readLiveReference(source: EditorAgentSource, id: string, doc: Text, dirty: boolean) {
  const range = source.ranges.get(id)
  if (!range || range.to - range.from > MAX_EDITOR_SELECTION) {
    return
  }
  const excerpt = editorExcerpt(doc, range)
  const { label, quote } = editorReference(source, dirty, excerpt)
  if (stripHiddenPromptCharacters(quote).removed) {
    return
  }
  return {
    source,
    range,
    doc,
    text: excerpt.text.replace(/\n$/, ''),
    attrs: { label, token: quote.trimEnd(), dirty }
  }
}

function EditorReferencePill({ node, selected, deleteNode, updateAttributes }: NodeViewProps) {
  const [open, setOpen] = useState(false)
  const live = useLiveReference(node.attrs.referenceId)
  const changed = live && live.attrs.token !== node.attrs.token
  function isCurrent() {
    return (
      live &&
      live.doc === live.source.view.state.doc &&
      live.source.ranges.get(node.attrs.referenceId) === live.range &&
      currentSourceFile(live.source)?.isDirty === live.attrs.dirty
    )
  }
  async function reveal() {
    const { revealCodePosition } = await loadCodePosition()
    if (live && isCurrent() && visibleEditor(live.source)) {
      setOpen(false)
      revealCodePosition(live.source.view, live.range.from, live.range.to)
    }
  }
  const t = useTranslate()
  const label = String(node.attrs.label)
  const [firstLine, ...lines] = String(node.attrs.token).replace(/^> ?/gm, '').split('\n')
  const header = node.attrs.dirty ? `${label} · ${t('editorAgent.dirty', 'Unsaved')}` : firstLine
  const fence = /^(`{3,})[\w.+#-]*$/.exec(lines[0] ?? '')?.[1]
  const end = fence ? lines.indexOf(fence, 1) : -1
  const preview =
    end > 0 ? [...lines.slice(1, end), ...lines.slice(end + 1)].join('\n') : lines.join('\n')
  const refresh = t('editorAgent.refresh', 'Update reference')
  const remove = t('editorAgent.remove', 'Remove code reference')
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline max-w-full cursor-pointer rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onMouseDown={(event) => event.preventDefault()}
            title={label}
          >
            <NativeChatPromptPill
              icon={changed ? RefreshCw : CodeXml}
              label={label}
              selected={selected}
              trailing={
                changed ? (
                  <span className="shrink-0 text-2xs">{t('editorAgent.changed', 'Changed')}</span>
                ) : undefined
              }
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="w-96 max-w-[90vw]"
          side="top"
          align="start"
          aria-label={label}
          collisionPadding={8}
          onCloseAutoFocus={(event) => event.preventDefault()}
          wheelScroll
        >
          <div className="flex max-h-[var(--radix-popover-content-available-height)] flex-col gap-2 p-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs font-medium" title={header}>
                {header}
              </span>
              {open && live && visibleEditor(live.source) && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  type="button"
                  aria-label={t('editorAgent.reveal', 'Reveal selection in editor')}
                  onClick={() => void reveal()}
                >
                  <Crosshair />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                aria-label={remove}
                onClick={deleteNode}
              >
                <X />
              </Button>
            </div>
            {open && changed && live.text !== preview ? (
              <Suspense fallback={null}>
                <SelectionDiff before={preview} after={live.text} />
              </Suspense>
            ) : (
              preview && (
                <pre className="scrollbar-sleek max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-xs">
                  {preview}
                </pre>
              )
            )}
            {changed && (
              <div className="flex items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                  title={live.attrs.label}
                >
                  {live.attrs.label}
                </span>
                <Button
                  type="button"
                  size="xs"
                  onClick={() => {
                    if (isCurrent()) {
                      updateAttributes(live.attrs)
                    }
                  }}
                >
                  <RefreshCw />
                  {refresh}
                </Button>
              </div>
            )}
            {node.attrs.referenceId && !live && (
              <p className="text-xs text-muted-foreground">
                {t('editorAgent.snapshot', 'Saved excerpt · Reselect the code to update it.')}
              </p>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  )
}

export const NativeChatEditorReference = Node.create({
  name: EDITOR_REFERENCE_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addNodeView: () => ReactNodeViewRenderer(EditorReferencePill),
  addAttributes: () => ({
    token: { default: '' },
    label: { default: '' },
    dirty: { default: false },
    referenceId: { default: null, rendered: false }
  }),
  renderText: ({ node }) => node.attrs.token,
  renderHTML: ({ node }) => ['span', {}, String(node.attrs.token)]
})

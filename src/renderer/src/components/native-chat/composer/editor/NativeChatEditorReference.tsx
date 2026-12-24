import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { CodeXml, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { NativeChatPromptPill } from './NativeChatPromptPill'
import { EDITOR_REFERENCE_NODE } from './native-chat-prompt-document-text'

function EditorReferencePill({ node, selected, deleteNode }: NodeViewProps) {
  const t = useTranslate()
  const label = String(node.attrs.label)
  const [firstLine, ...lines] = String(node.attrs.token).replace(/^> ?/gm, '').split('\n')
  const header = node.attrs.dirty ? `${label} · ${t('editorAgent.dirty', 'Unsaved')}` : firstLine
  const fence = /^(`{3,})[\w.+#-]*$/.exec(lines[0] ?? '')?.[1]
  const end = fence ? lines.indexOf(fence, 1) : -1
  const preview =
    end > 0 ? [...lines.slice(1, end), ...lines.slice(end + 1)].join('\n') : lines.join('\n')
  const remove = t('editorAgent.remove', 'Remove code reference')
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline max-w-full cursor-pointer text-left"
            onMouseDown={(event) => event.preventDefault()}
            title={label}
          >
            <NativeChatPromptPill icon={CodeXml} label={label} selected={selected} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="w-96 max-w-[90vw]"
          side="top"
          align="start"
          aria-label={label}
          collisionPadding={8}
          wheelScroll
        >
          <div className="flex max-h-[var(--radix-popover-content-available-height)] flex-col gap-2 p-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs font-medium" title={header}>
                {header}
              </span>
              <button
                type="button"
                className="flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={deleteNode}
              >
                <X className="size-3.5" />
                {remove}
              </button>
            </div>
            {preview && (
              <pre className="scrollbar-sleek max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-xs">
                {preview}
              </pre>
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
    dirty: { default: false }
  }),
  renderText: ({ node }) => node.attrs.token,
  renderHTML: ({ node }) => ['span', {}, String(node.attrs.token)]
})

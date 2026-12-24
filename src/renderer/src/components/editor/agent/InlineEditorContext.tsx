// @protected-copy scope=file
import { Braces, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import {
  currentSourceFile,
  useEditorAgentViews,
  visibleEditor,
  type InlineSelection
} from './editor-agent-source'
import { canReplaceSelection } from './inline-editor-transaction'
import { editorCodeWindow } from './editor-code-window'
import { stickyScopeHeaders } from '../codemirror/sticky-scope-headers'
import { editorOutline } from '../codemirror/openidea-editor-outline'
import { isDocumentViewPairingCurrent } from '../codemirror/openidea-document-view-query'
import type { EditorSurroundingCode } from '../../../../../shared/editor/editor-inline-edit'
import { stripHiddenPromptCharacters } from '../../../../../shared/text/prompt-hidden-characters'

export function isCurrentInlineEdit(snapshot: InlineSelection) {
  const { source } = snapshot
  const file = currentSourceFile(source)
  return Boolean(
    file &&
    !file.readOnly &&
    !file.externalMutation &&
    !source.getContext().readOnly &&
    useEditorAgentViews.getState().inline === snapshot &&
    canReplaceSelection(snapshot, source.view.state) &&
    visibleEditor(source)
  )
}

export function inlineSurroundings({ source, doc, selection }: InlineSelection) {
  const { state } = source.view
  if (state.doc !== doc) {
    return
  }
  const { from, to } = selection.main
  const bounds = editorCodeWindow(doc, from, to)
  const firstLine = doc.lineAt(bounds.from).number
  const outline = state.field(editorOutline, false)
  const symbols = isDocumentViewPairingCurrent(outline?.pairing) ? outline?.roots : undefined
  const scope = stickyScopeHeaders(state, from, symbols ?? [])
    .filter((header) => header.line < firstLine)
    .slice(-3)
    .map((header) => header.text)
    .join('\n')
  const context = {
    scope,
    before: doc.sliceString(bounds.from, from),
    after: doc.sliceString(to, bounds.to)
  }
  const code = Object.values(context).join('')
  return code && !stripHiddenPromptCharacters(code).removed ? context : undefined
}

export function InlineEditorContext({
  context,
  included,
  onChange,
  disabled
}: {
  context: EditorSurroundingCode
  included: boolean
  onChange: (value: boolean) => void
  disabled: boolean
}) {
  const t = useTranslate()
  const title = t('editorAgent.nearby', 'Nearby code')
  const toggle = t('editorAgent.include', 'Include nearby code')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant={included ? 'secondary' : 'ghost'}
          aria-pressed={included}
          aria-label={title}
          title={title}
        >
          <Braces />
          <span className="hidden @md/agent:inline">{title}</span>
          {included && <Check />}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        collisionPadding={8}
        className="w-96 max-w-[90vw]"
        wheelScroll
        aria-label={title}
      >
        <div className="scrollbar-sleek max-h-[min(20rem,var(--radix-popover-content-available-height,20rem))] space-y-2 overflow-auto p-2">
          <Button
            type="button"
            size="xs"
            variant="ghost-inset"
            disabled={disabled}
            aria-pressed={included}
            onClick={() => onChange(!included)}
          >
            <Check className={included ? 'size-3.5' : 'invisible size-3.5'} />
            {toggle}
          </Button>
          <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-xs">
            {context.scope && `${context.scope}\n…\n`}
            {context.before}
            <mark className="rounded bg-accent px-1 text-accent-foreground">
              {t('editorAgent.selected', 'Selected code')}
            </mark>
            {context.after}
          </pre>
        </div>
      </PopoverContent>
    </Popover>
  )
}

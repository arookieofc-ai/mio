// @protected-copy scope=file
import { useEffect, useMemo, useRef, useState } from 'react'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { SelectionDiff } from './SelectionDiff'
import { useSelectionOverlay } from './use-selection-overlay'
import { InlineEditorContext, inlineSurroundings, isCurrentInlineEdit } from './InlineEditorContext'
import { stripHiddenPromptCharacters } from '../../../../../shared/text/prompt-hidden-characters'
import { Check, Square, WandSparkles, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useAppStore } from '@/store'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { resolveEditorHost } from '@/lib/editor/file-operations/editor-language-host'
import {
  MAX_EDITOR_INSTRUCTION,
  MAX_EDITOR_REPLACEMENT
} from '../../../../../shared/editor/editor-inline-edit'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useEditorAgentViews, type InlineSelection } from './editor-agent-source'
import { inlineEditTransaction } from './inline-editor-transaction'
import { editorExcerpt, editorSelectionLabel } from './editor-selection'

export default function InlineEditor({ snapshot }: { snapshot: InlineSelection }) {
  const t = useTranslate()
  const { source, doc, selection } = snapshot
  const { view } = source
  const excerpt = useMemo(() => editorExcerpt(doc, selection.main), [doc, selection])
  const panel = useSelectionOverlay(view)
  const input = useRef<HTMLTextAreaElement>(null)
  const surroundings = useMemo(() => inlineSurroundings(snapshot), [snapshot])
  const [included, setIncluded] = useState(true)
  const [instruction, setInstruction] = useState('')
  const [agent, setAgent] = useState<'claude' | 'codex'>(() =>
    useAppStore.getState().settings?.defaultTuiAgent === 'claude' ? 'claude' : 'codex'
  )
  const [replacement, setReplacement] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const cancel = useRef<(() => void) | null>(null)
  const stale = t('editorAgent.stale', 'The editor or workspace changed. Try again from the file.')
  const hasEdit = replacement !== undefined
  const stop = t('editorAgent.stopGenerating', 'Stop generating')
  const reject = t('editorAgent.reject', 'Discard')
  const title = t('editorAgent.inline', 'Edit inline with AI')
  useEffect(() => {
    function check() {
      if (!isCurrentInlineEdit(snapshot)) {
        cancel.current?.()
        setError(stale)
        setReplacement(undefined)
      }
    }
    const observer = new ResizeObserver(check)
    observer.observe(view.dom)
    const stop = useAppStore.subscribe((state, previous) => {
      if (
        state.openFiles !== previous.openFiles ||
        state.activeWorktreeId !== previous.activeWorktreeId ||
        state.activeWorkspaceExecutionHostId !== previous.activeWorkspaceExecutionHostId ||
        state.groupsByWorktree !== previous.groupsByWorktree
      ) {
        check()
      }
    })
    const stopRevisions = onRuntimeEnvironmentRevisionsPublished(check)
    return () => {
      stop()
      observer.disconnect()
      stopRevisions()
      cancel.current?.()
    }
  }, [snapshot, stale, view])

  function stopGenerating() {
    cancel.current?.()
    input.current?.focus()
  }

  function close() {
    cancel.current?.()
    if (useEditorAgentViews.getState().inline === snapshot) {
      useEditorAgentViews.setState({ inline: undefined })
      if (view.dom.isConnected) {
        view.focus()
      }
    }
  }

  function accept() {
    if (busy) {
      return
    }
    if (replacement === undefined || !isCurrentInlineEdit(snapshot)) {
      setError(stale)
      setReplacement(undefined)
      return
    }
    const transaction = inlineEditTransaction(view.state, snapshot, replacement)
    if (transaction) {
      view.dispatch(transaction)
      source.history.getState().record([
        {
          kind: 'inline',
          id: snapshot.revision,
          timestamp: Date.now(),
          title: TUI_AGENT_DISPLAY_NAMES[agent],
          line: excerpt.line,
          before: excerpt.text,
          after: replacement
        }
      ])
      view.focus()
    }
  }

  async function generate() {
    if (!instruction.trim() || busy || cancel.current) {
      return
    }
    if (!isCurrentInlineEdit(snapshot)) {
      setError(stale)
      return
    }
    if (
      [instruction, excerpt.text, source.relativePath].some(
        (text) => stripHiddenPromptCharacters(text).removed
      )
    ) {
      setError(
        t(
          'editorAgent.unsafe',
          'The selection or instruction contains hidden characters. Remove them before editing.'
        )
      )
      return
    }
    const context = source.getContext()
    const target = resolveEditorHost(context)
    if (
      !target ||
      (target.kind === 'environment' ? target.environmentId : null) !== source.environmentId
    ) {
      setError(
        t('editorAgent.unsupported', 'Inline editing requires a connected Mio workspace host.')
      )
      return
    }
    const params = {
      runId: createNonSecureContextUuid(),
      worktree: toRuntimeWorktreeSelector(source.worktreeId)
    }
    const expectedEnvironmentPairingRevision = source.registration?.revision
    const abort = new AbortController()
    cancel.current = () => {
      cancel.current = null
      abort.abort()
      setBusy(false)
      void callRuntimeRpc(target, 'editor.cancelInlineEdit', params, {
        expectedEnvironmentPairingRevision,
        wake: false
      }).catch(() => {})
    }
    setBusy(true)
    setError(undefined)
    input.current?.focus()
    try {
      const result = await callRuntimeRpc<{ replacement: string | null }>(
        target,
        'editor.inlineEdit',
        {
          ...params,
          agent,
          expectedRoot: source.root,
          relativePath: source.relativePath,
          language: context.language,
          line: excerpt.line,
          selection: excerpt.text,
          context: included ? surroundings : undefined,
          previousReplacement: replacement,
          instruction
        },
        { expectedEnvironmentPairingRevision, signal: abort.signal, timeoutMs: 150_000 }
      )
      if (abort.signal.aborted) {
        return
      }
      if (!isCurrentInlineEdit(snapshot)) {
        setError(stale)
      } else if (
        typeof result.replacement !== 'string' ||
        result.replacement.length > MAX_EDITOR_REPLACEMENT ||
        stripHiddenPromptCharacters(result.replacement).removed
      ) {
        setError(t('editorAgent.invalid', 'The agent returned an invalid edit. Try again.'))
      } else if (result.replacement === excerpt.text || result.replacement === replacement) {
        setError(t('editorAgent.same', 'The agent proposed no changes.'))
      } else {
        setReplacement(result.replacement)
        setInstruction('')
      }
    } catch {
      if (!abort.signal.aborted) {
        setError(
          t(
            'editorAgent.failed',
            'Could not generate an edit. Check the agent, sign-in and workspace host version.'
          )
        )
      }
    }
    if (!abort.signal.aborted) {
      cancel.current = null
      setBusy(false)
    }
  }

  return (
    <div
      ref={panel}
      className="scrollbar-sleek absolute z-30 flex max-h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)] max-w-xl flex-col gap-2 overflow-auto rounded-lg border border-floating-border bg-popover p-2 text-popover-foreground shadow-floating"
      role="dialog"
      aria-label={title}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.defaultPrevented ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target)
        ) {
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (busy) {
            stopGenerating()
          } else {
            close()
          }
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && hasEdit) {
          event.preventDefault()
          event.stopPropagation()
          accept()
        }
      }}
    >
      <div className="flex items-center gap-2">
        <WandSparkles className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {editorSelectionLabel(source, excerpt)}
        </span>
        {surroundings && (
          <InlineEditorContext
            context={surroundings}
            included={included}
            onChange={setIncluded}
            disabled={busy}
          />
        )}
        <Select
          value={agent}
          disabled={busy}
          onValueChange={(value) => {
            setAgent(value === 'claude' ? 'claude' : 'codex')
            setReplacement(undefined)
          }}
        >
          <SelectTrigger aria-label={title} size="xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="codex">{TUI_AGENT_DISPLAY_NAMES.codex}</SelectItem>
            <SelectItem value="claude">{TUI_AGENT_DISPLAY_NAMES.claude}</SelectItem>
          </SelectContent>
        </Select>
        <Button type="button" size="icon-xs" variant="ghost" aria-label={reject} onClick={close}>
          <X />
        </Button>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Textarea
          ref={input}
          autoFocus
          rows={1}
          className="max-h-32 min-h-8 resize-none [field-sizing:content]"
          value={instruction}
          readOnly={busy}
          maxLength={MAX_EDITOR_INSTRUCTION}
          aria-label={title}
          placeholder={
            hasEdit
              ? t('editorAgent.followUp', 'Describe another change…')
              : t('editorAgent.instruction', 'Describe the change to the selection…')
          }
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              event.preventDefault()
              event.stopPropagation()
              if (!event.repeat) {
                void generate()
              }
            }
          }}
          onChange={(event) => {
            setInstruction(event.target.value)
            setError(undefined)
          }}
        />
        {busy ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            title={stop}
            aria-label={stop}
            onClick={stopGenerating}
          >
            <Square />
            {t('editorAgent.busy', 'Generating…')}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={!instruction.trim()}
            onClick={() => void generate()}
          >
            {hasEdit ? t('editorAgent.refine', 'Refine') : t('editorAgent.preview', 'Preview edit')}
            <ShortcutKeyCombo
              keys={['↵']}
              size="compact"
              className="hidden @md/agent:inline-flex"
            />
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {replacement !== undefined && (
        <>
          <SelectionDiff before={excerpt.text} after={replacement} />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="xs" onClick={close}>
              {reject}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={replacement === '' ? 'destructive' : 'default'}
              disabled={busy}
              onClick={accept}
            >
              <Check />
              {replacement === ''
                ? t('editorAgent.delete', 'Delete selection')
                : t('editorAgent.accept', 'Accept edit')}
              <ShortcutKeyCombo
                keys={[getShortcutPlatform() === 'darwin' ? '⌘' : 'Ctrl', '↵']}
                size="compact"
                className="hidden @xs/agent:inline-flex"
              />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

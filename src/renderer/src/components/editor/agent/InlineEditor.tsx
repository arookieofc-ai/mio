// @protected-copy scope=file
import { useEffect, useMemo, useRef, useState } from 'react'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { diffLines } from 'diff'
import { stripHiddenPromptCharacters } from '../../../../../shared/text/prompt-hidden-characters'
import { Check, WandSparkles, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import {
  currentSourceFile,
  visibleEditor,
  useEditorAgentViews,
  type InlineSelection
} from './editor-agent-source'
import { inlineEditTransaction, canReplaceSelection } from './inline-editor-transaction'
import { editorExcerpt, editorSelectionLabel } from './editor-selection'

function isCurrentInlineEdit(snapshot: InlineSelection) {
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

export default function InlineEditor({ snapshot }: { snapshot: InlineSelection }) {
  const t = useTranslate()
  const { source, doc, selection } = snapshot
  const { view } = source
  const excerpt = useMemo(() => editorExcerpt(doc, selection.main), [doc, selection])
  const [instruction, setInstruction] = useState('')
  const [agent, setAgent] = useState<'claude' | 'codex'>(() =>
    useAppStore.getState().settings?.defaultTuiAgent === 'claude' ? 'claude' : 'codex'
  )
  const [replacement, setReplacement] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const cancel = useRef<(() => void) | null>(null)
  const stale = t('editorAgent.stale', 'The editor or workspace changed. Try again from the file.')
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
    if (replacement === undefined || !isCurrentInlineEdit(snapshot)) {
      setError(stale)
      setReplacement(undefined)
      return
    }
    const transaction = inlineEditTransaction(view.state, snapshot, replacement)
    if (transaction) {
      view.dispatch(transaction)
      view.focus()
    }
  }

  async function generate() {
    if (!instruction.trim() || busy) {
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
      void callRuntimeRpc(target, 'editor.cancelInlineEdit', params, {
        expectedEnvironmentPairingRevision,
        wake: false
      }).catch(() => {})
    }
    setBusy(true)
    setReplacement(undefined)
    setError(undefined)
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
          instruction
        },
        { expectedEnvironmentPairingRevision, signal: abort.signal, timeoutMs: 150_000 }
      )
      if (abort.signal.aborted || !isCurrentInlineEdit(snapshot)) {
        setError(stale)
      } else if (
        typeof result.replacement !== 'string' ||
        result.replacement.length > MAX_EDITOR_REPLACEMENT ||
        stripHiddenPromptCharacters(result.replacement).removed
      ) {
        setError(t('editorAgent.invalid', 'The agent returned an invalid edit. Try again.'))
      } else if (result.replacement === excerpt.text) {
        setError(t('editorAgent.same', 'The agent proposed no changes.'))
      } else {
        setReplacement(result.replacement)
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
    cancel.current = null
    setBusy(false)
  }

  return (
    <div
      className="absolute inset-x-3 top-3 z-30 mx-auto flex max-h-[calc(100%-1.5rem)] max-w-2xl flex-col gap-2 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-lg"
      role="dialog"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="flex items-center gap-2">
        <WandSparkles className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {editorSelectionLabel(source, excerpt)}
        </span>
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
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void generate()
        }}
      >
        <Input
          autoFocus
          value={instruction}
          readOnly={busy}
          maxLength={MAX_EDITOR_INSTRUCTION}
          aria-label={title}
          placeholder={t('editorAgent.instruction', 'Describe the change to the selection…')}
          onChange={(event) => {
            setInstruction(event.target.value)
            setReplacement(undefined)
            setError(undefined)
          }}
        />
        <Button type="submit" size="sm" disabled={busy || !instruction.trim()}>
          {busy ? t('editorAgent.busy', 'Generating…') : t('editorAgent.preview', 'Preview edit')}
        </Button>
      </form>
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
              onClick={accept}
            >
              <Check />
              {replacement === ''
                ? t('editorAgent.delete', 'Delete selection')
                : t('editorAgent.accept', 'Accept edit')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function selectionChanges(before: string, after: string) {
  const parts = diffLines(before, after, { maxEditLength: 1024, timeout: 25 }) ?? [
    { value: before, removed: true, added: false },
    { value: after, removed: false, added: true }
  ]
  let offset = 0
  return parts.map((part) => {
    const start = offset
    offset += part.value.length
    return { ...part, start }
  })
}

function SelectionDiff({ before, after }: { before: string; after: string }) {
  const t = useTranslate()
  const changes = useMemo(() => selectionChanges(before, after), [before, after])
  return (
    <pre className="scrollbar-sleek min-h-0 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border font-mono text-xs">
      {changes.map(({ value, added, removed, start }) => (
        <span
          key={start}
          className={
            added
              ? 'block bg-[var(--diff-added-background)] px-2'
              : removed
                ? 'block bg-[var(--diff-removed-background)] px-2'
                : 'block px-2'
          }
        >
          {value.replace(/\n$/, '').replace(/^/gm, added ? '+ ' : removed ? '− ' : '  ')}
          {(added || removed) &&
            !value.endsWith('\n') &&
            before.endsWith('\n') !== after.endsWith('\n') && (
              <span className="block text-muted-foreground">
                \\ {t('editorAgent.eol', 'No newline at end of selection')}
              </span>
            )}
        </span>
      ))}
    </pre>
  )
}

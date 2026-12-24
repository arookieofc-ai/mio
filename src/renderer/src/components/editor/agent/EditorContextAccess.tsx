// @protected-copy scope=file
import { useEffect, useState } from 'react'
import { ScanText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { resolveEditorHost } from '@/lib/editor/file-operations/editor-language-host'
import {
  EditorContextFrame,
  type EditorContextPayload
} from '../../../../../shared/rpc-contract/editor/editor-context'
import {
  currentSourceFile,
  visibleEditor,
  useEditorAgentViews,
  type EditorAgentSource
} from './editor-agent-source'
import { captureEditorContext } from './editor-context-snapshot'

type Pending = {
  id: string
  via: 'local-cli' | 'paired-cli'
  data: EditorContextPayload
  answer: (allow: boolean) => void
}

export function EditorContextAccess({ viewId }: { viewId: string }) {
  const source = useEditorAgentViews((state) => state.views.get(viewId))
  return source ? (
    <ContextSwitch
      key={JSON.stringify([
        source.viewId,
        source.owner,
        source.fileId,
        source.registration?.revision
      ])}
      source={source}
    />
  ) : null
}

function EditorContextPreview({ data }: { data: EditorContextPayload }) {
  const t = useTranslate()
  const dirty = t('editorAgent.dirty', 'Unsaved')
  const title =
    data.scope === 'files'
      ? t('editorAgent.fileList', 'Open files ({{count}})', { count: data.files.length })
      : data.scope === 'diagnostics'
        ? t('editorAgent.diagnostics', 'Diagnostics ({{count}})', {
            count: data.diagnostics.length
          })
        : t('editorAgent.selected', 'Selected code')
  const fileInfo = (file: { path: string; dirty: boolean; language: string }) =>
    [file.path, file.language, file.dirty && dirty].filter(Boolean).join(' · ')
  const content =
    data.scope === 'files'
      ? data.files.map(fileInfo).join('\n')
      : data.scope === 'selection'
        ? data.selection.text
        : data.diagnostics
            .map(({ line, column, severity, source, message }) =>
              [`${line}:${column}`, severity, source, message].filter(Boolean).join(' ')
            )
            .join('\n')
  return (
    <div className="scrollbar-sleek min-h-0 space-y-1.5 overflow-auto overscroll-contain text-xs">
      <div className="font-medium">{title}</div>
      {data.scope !== 'files' && (
        <p className="break-words text-muted-foreground">
          {fileInfo(data.file)}
          {data.scope === 'selection' &&
            ` · ${data.selection.line}:${data.selection.column}–${data.selection.endLine}:${data.selection.endColumn}`}
        </p>
      )}
      {content && (
        <pre className="scrollbar-sleek max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono">
          {content}
        </pre>
      )}
      {data.scope !== 'selection' && data.truncated && (
        <p>{t('editorAgent.truncated', 'Only the items shown will be shared.')}</p>
      )}
      <details className="text-muted-foreground">
        <summary className="cursor-pointer">{t('editorAgent.details', 'View exact data')}</summary>
        <pre className="mt-1 whitespace-pre-wrap break-words font-mono">
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>
    </div>
  )
}

function ContextSwitch({ source }: { source: EditorAgentSource }) {
  const t = useTranslate()
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const unavailable = t(
    'editorAgent.unavailable',
    'Context requests unavailable. Check the workspace host and other editors.'
  )
  const refused = t('editorAgent.refused', 'Context not shared. Check the selection and try again.')

  useEffect(() => {
    setPending(undefined)
    setReady(false)
    if (!enabled) {
      return
    }
    const target = resolveEditorHost(source.getContext())
    if (
      !target ||
      !currentSourceFile(source) ||
      (target.kind === 'environment' ? target.environmentId : null) !== source.environmentId
    ) {
      toast.info(unavailable)
      setEnabled(false)
      return
    }
    const worktree = toRuntimeWorktreeSelector(source.worktreeId)
    let active = true
    let requested: string | undefined
    let stream: { unsubscribe: () => void } | undefined
    function stop() {
      if (active) {
        active = false
        setReady(false)
        setPending(undefined)
        setEnabled(false)
        stream?.unsubscribe()
      }
    }
    const fail = () => {
      if (active) {
        toast.info(unavailable)
        stop()
      }
    }
    const unsubscribe = useAppStore.subscribe((state) => {
      if (state.activeWorktreeId !== source.worktreeId || !currentSourceFile(source, state)) {
        stop()
      }
    })
    const unsubscribePairings = onRuntimeEnvironmentRevisionsPublished(() => {
      if (source.environmentId && !currentSourceFile(source)) {
        stop()
      }
    })
    const visibility = new ResizeObserver(() => {
      if (!visibleEditor(source)) {
        stop()
      }
    })
    visibility.observe(source.view.dom)
    void subscribeRuntimeRpc(
      target,
      'editor.contextConnect',
      { worktree, expectedRoot: source.root },
      {
        onClose: fail,
        onError: fail,
        onEvent(raw) {
          if (!active) {
            return
          }
          const frame = EditorContextFrame.safeParse(raw)
          if (!frame.success) {
            fail()
            return
          }
          const event = frame.data
          if (event.kind === 'ready') {
            setReady(true)
            return
          }
          if (event.kind === 'done') {
            if (requested === event.id) {
              requested = undefined
            }
            setPending((value) => (value?.id === event.id ? undefined : value))
            return
          }
          requested = event.id
          const data = captureEditorContext(source, event.scope)
          const answer = (allow: boolean) => {
            if (!active || requested !== event.id) {
              return
            }
            requested = undefined
            setPending(undefined)
            const current = allow && data ? captureEditorContext(source, event.scope) : null
            const share = current && JSON.stringify(current) === JSON.stringify(data) ? data : null
            if (!data || (allow && !share)) {
              toast.info(refused)
            }
            void callRuntimeRpc<{ accepted: boolean }>(
              target,
              'editor.contextAnswer',
              { worktree, id: event.id, data: share },
              { wake: false, expectedEnvironmentPairingRevision: source.registration?.revision }
            )
              .then((result) => {
                if (share && !result.accepted) {
                  toast.info(refused)
                }
              })
              .catch(fail)
          }
          if (data) {
            setPending({ id: event.id, via: event.via, data, answer })
          } else {
            answer(false)
          }
        }
      }
    )
      .then((opened) => {
        if (active) {
          stream = opened
        } else {
          opened.unsubscribe()
        }
      })
      .catch(fail)
    return () => {
      unsubscribe()
      unsubscribePairings()
      visibility.disconnect()
      active = false
      stream?.unsubscribe()
    }
  }, [enabled, source, unavailable, refused])

  const label = ready
    ? t('editorAgent.stop', 'Stop context requests')
    : enabled
      ? t('editorAgent.request', 'Connecting…')
      : t('editorAgent.listen', 'Allow context requests')
  const description = t(
    'editorAgent.consent',
    'Approve each request before the agent can read any editor context.'
  )
  return (
    <Popover
      open={Boolean(pending)}
      onOpenChange={(open) => {
        if (!open) {
          pending?.answer(false)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="xs"
          type="button"
          aria-label={label}
          title={`${label} · ${description}`}
          variant={enabled ? 'secondary' : 'ghost'}
          aria-pressed={enabled}
          onClick={() => {
            if (!pending) {
              setReady(false)
              setEnabled((value) => !value)
            }
          }}
        >
          <ScanText />
          <span className="hidden @2xl/debug:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      {pending && (
        <PopoverContent
          wheelScroll
          aria-label={description}
          collisionPadding={8}
          className="w-96 max-w-[90vw]"
          align="start"
          side="top"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div className="flex max-h-[min(85vh,var(--radix-popover-content-available-height,85vh))] flex-col gap-2 p-3">
            <p className="text-sm font-medium">
              {pending.via === 'local-cli'
                ? t('editorAgent.local', 'Share with a CLI on this workspace host?')
                : t('editorAgent.paired', 'Share with a CLI using this device pairing?')}
            </p>
            <EditorContextPreview key={pending.id} data={pending.data} />
            <div className="flex justify-end gap-2">
              <Button type="button" size="xs" variant="ghost" onClick={() => pending.answer(false)}>
                {t('editorAgent.deny', 'Deny')}
              </Button>
              <Button type="button" size="xs" onClick={() => pending.answer(true)}>
                {t('editorAgent.share', 'Share once')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}

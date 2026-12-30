// @protected-copy scope=file
import { ScanText } from 'lucide-react'
import { SecuritySurface } from '@/components/ui/security-surface'
import { useEditorContextConnection } from './use-editor-context-connection'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { EditorContextPayload } from '../../../../../shared/rpc-contract/editor/editor-context'
import { useEditorAgentViews, type EditorAgentSource } from './editor-agent-source'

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
  const { ready, pending, enabled, setEnabled, sharing } = useEditorContextConnection(source)
  const label = sharing
    ? t('editorAgent.stopSharing', 'Stop sharing with MCP')
    : ready
      ? t('editorAgent.stop', 'Stop context requests')
      : enabled
        ? t('editorAgent.request', 'Connecting…')
        : t('editorAgent.listen', 'Allow context requests')
  const description = t(
    'editorAgent.review',
    'Review the exact data before sharing it with an agent.'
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
              setEnabled((value) => !value)
            }
          }}
        >
          <ScanText />
          <span className={sharing ? 'inline' : 'hidden @2xl/debug:inline'}>{label}</span>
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
          <SecuritySurface>
            <div className="flex max-h-[min(85vh,var(--radix-popover-content-available-height,85vh))] flex-col gap-2 bg-popover p-3 text-popover-foreground">
              <p className="text-sm font-medium">
                {pending.via === 'local-cli'
                  ? t('editorAgent.local', 'Share with a CLI on this workspace host?')
                  : t('editorAgent.paired', 'Share with a CLI using this device pairing?')}
              </p>
              <EditorContextPreview key={pending.id} data={pending.data} />
              {pending.repeatable && (
                <Button
                  type="button"
                  size="menu"
                  variant="secondary"
                  className="h-auto min-h-8 whitespace-normal"
                  onClick={() => pending.answer(true, true)}
                >
                  {t(
                    'editorAgent.repeat',
                    'Share identical data with this MCP session for 5 minutes'
                  )}
                </Button>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => pending.answer(false)}
                >
                  {t('editorAgent.deny', 'Deny')}
                </Button>
                <Button type="button" size="xs" onClick={() => pending.answer(true)}>
                  {t('editorAgent.share', 'Share once')}
                </Button>
              </div>
            </div>
          </SecuritySurface>
        </PopoverContent>
      )}
    </Popover>
  )
}

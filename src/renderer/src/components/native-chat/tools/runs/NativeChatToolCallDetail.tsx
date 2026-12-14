import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { formatToolDuration } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import { NativeChatToolDetailCopyButton } from '../lines/NativeChatToolDetailCopyButton'
import type {
  NativeChatToolCallsInspectorDirection,
  NativeChatToolCallsInspectorEntry,
  NativeChatToolCallsInspectorFilter,
  NativeChatToolCallsInspectorSort,
  NativeChatToolCallsInspectorStatus
} from './native-chat-tool-calls-inspector-model'
import { nativeChatToolCallsInspectorStatusLabel } from './native-chat-tool-call-status-label'

export { nativeChatToolCallsInspectorStatusLabel } from './native-chat-tool-call-status-label'

export const NATIVE_CHAT_TOOL_CALLS_INSPECTOR_STATUS_CLASS: Record<
  NativeChatToolCallsInspectorStatus,
  string
> = {
  running: 'text-chat-foreground',
  completed: 'text-chat-foreground-faint',
  failed: 'text-destructive',
  interrupted: 'text-chat-warning',
  unknown: 'text-chat-foreground-faint'
}

export function nativeChatToolCallsInspectorFilterLabel(
  filter: NativeChatToolCallsInspectorFilter,
  t: Translate
): string {
  switch (filter) {
    case 'failed':
      return t('components.native-chat.tool.inspector.filters.failed', 'Failed')
    case 'mcp':
      return t('components.native-chat.tool.inspector.filters.mcp', 'MCP')
    case 'files':
      return t('components.native-chat.tool.inspector.filters.files', 'Files')
    case 'commands':
      return t('components.native-chat.tool.inspector.filters.commands', 'Commands')
    case 'all':
      return t('components.native-chat.tool.inspector.filters.all', 'All')
  }
}

export function nativeChatToolCallsInspectorDuration(
  entry: NativeChatToolCallsInspectorEntry,
  t: Translate
): string | null {
  return entry.durationMs === null
    ? null
    : formatToolDuration(entry.durationMs, (value) =>
        t('components.native-chat.tool.milliseconds', '{{value0}}ms', { value0: value })
      )
}

export function NativeChatToolCallSortHeader({
  column,
  label,
  sort,
  direction,
  onSort,
  align = 'start',
  className
}: {
  column: NativeChatToolCallsInspectorSort
  label: string
  sort: NativeChatToolCallsInspectorSort
  direction: NativeChatToolCallsInspectorDirection
  onSort: (column: NativeChatToolCallsInspectorSort) => void
  align?: 'start' | 'end'
  className?: string
}): React.JSX.Element {
  const active = sort === column
  const Icon = active && direction === 'desc' ? ArrowDown : ArrowUp
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(align === 'end' ? 'text-right' : 'text-left', className)}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap text-2xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          align === 'end' && 'flex-row-reverse'
        )}
      >
        {label}
        <Icon className={cn('size-3 shrink-0', active ? 'opacity-100' : 'opacity-0')} aria-hidden />
      </button>
    </th>
  )
}

export function NativeChatToolCallDetail({
  entry
}: {
  entry: NativeChatToolCallsInspectorEntry
}): React.JSX.Element {
  const t = useTranslate()
  const duration = nativeChatToolCallsInspectorDuration(entry, t)
  const copyFailed = t(
    'components.native-chat.tool.inspector.copyFailed',
    "Couldn't copy to the clipboard."
  )
  return (
    <div className="divide-y divide-border/50">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
        <span className="min-w-0 truncate font-mono font-medium text-foreground">{entry.name}</span>
        <span
          className={cn('shrink-0', NATIVE_CHAT_TOOL_CALLS_INSPECTOR_STATUS_CLASS[entry.status])}
        >
          {nativeChatToolCallsInspectorStatusLabel(entry.status, t)}
        </span>
        {duration ? (
          <span className="shrink-0 tabular-nums text-muted-foreground">{duration}</span>
        ) : null}
        {entry.attempt !== null ? (
          <span className="shrink-0 text-muted-foreground">
            {t('components.native-chat.tool.inspector.retry', 'Provider attempt {{value0}}', {
              value0: entry.attempt
            })}
          </span>
        ) : null}
      </div>
      <div className="space-y-1 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('components.native-chat.tool.inspector.input', 'Input')}
          </span>
          <NativeChatToolDetailCopyButton
            text={entry.copyInput}
            label={t('components.native-chat.tool.inspector.copyInput', 'Copy input')}
            successMessage={t(
              'components.native-chat.tool.inspector.copied',
              'Copied to clipboard'
            )}
            failureMessage={copyFailed}
          />
        </div>
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-2 font-mono text-chat-code text-foreground scrollbar-sleek">
          {entry.inputText}
        </pre>
      </div>
      <div className="space-y-1 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('components.native-chat.tool.inspector.output', 'Output')}
          </span>
          {entry.copyOutput !== null ? (
            <NativeChatToolDetailCopyButton
              text={entry.copyOutput}
              label={t('components.native-chat.tool.inspector.copyOutput', 'Copy output')}
              successMessage={t(
                'components.native-chat.tool.inspector.copied',
                'Copied to clipboard'
              )}
              failureMessage={copyFailed}
            />
          ) : null}
        </div>
        {entry.outputText === null ? (
          <p className="text-xs text-muted-foreground">
            {t('components.native-chat.tool.inspector.noOutput', 'No output recorded.')}
          </p>
        ) : (
          <pre
            className={cn(
              'max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-2 font-mono text-chat-code scrollbar-sleek',
              entry.outputIsError ? 'text-destructive' : 'text-foreground'
            )}
          >
            {entry.outputText}
          </pre>
        )}
      </div>
    </div>
  )
}

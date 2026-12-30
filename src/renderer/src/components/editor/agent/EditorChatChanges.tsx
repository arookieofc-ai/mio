import { lazy, Suspense, useState } from 'react'
import { ChevronRight, CornerDownLeft, History } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import type { NativeChatDiffTarget } from '../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { requestChatDiffReveal } from '@/store/native-chat/chat-turn-diffs-focus'
import { getChatTurnDiffRecord } from '@/store/native-chat/chat-turn-diffs-store'
import {
  currentSourceFile,
  useCurrentSourceFile,
  useEditorAgentViews,
  type EditorAgentSource
} from './editor-agent-source'
import { useEditorFileChanges } from './use-editor-file-changes'

const ChatDiff = lazy(async () => ({
  default: (await import('../../right-sidebar/source-control/chat-changes/ChatChangeFileDiffBody'))
    .ChatChangeFileDiffBody
}))
const InlineDiff = lazy(async () => ({ default: (await import('./SelectionDiff')).SelectionDiff }))
const loadNavigation = () => import('../codemirror/openidea-navigation')
const CHANGE_TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
const CHANGE_DATE: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

export function EditorChatChanges({ viewId }: { viewId: string }) {
  const source = useEditorAgentViews((state) => state.views.get(viewId))
  const file = useCurrentSourceFile(source)
  return source && file ? <FileChanges key={source.fileId} source={source} /> : null
}

function FileChanges({ source }: { source: EditorAgentSource }) {
  const t = useTranslate()
  const changes = useEditorFileChanges(source)
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState<string>()
  const [query, setQuery] = useState('')
  const history = t('ideFileHistory.title', 'Local History…')
  const title = t('editorAgent.changes', 'Agent changes ({{count}})', { count: changes.length })
  const search = t('editorAgent.search', 'Filter changes')
  const reveal = t('components.rightSidebar.chatChanges.revealInChat', 'Reveal in chat')

  async function openHistory() {
    setOpen(false)
    const { captureEditorNavigation } = await loadNavigation()
    const request =
      currentSourceFile(source) && captureEditorNavigation(source.view)?.fileHistory?.()
    if (request) {
      useCodeIntelligenceStore.setState({ fileHistoryRequest: request })
    } else {
      toast.info(t('ideDocument.unavailable', 'The IDE service is unavailable for this file.'))
    }
  }
  if (!changes.length) {
    return (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        title={history}
        aria-label={history}
        onClick={() => void openHistory()}
      >
        <History />
        <span className="hidden @xl/debug:inline">{history}</span>
      </Button>
    )
  }
  const term = changes.length > 5 ? query.trim().toLowerCase() : ''
  const filtered = term
    ? changes.filter((entry) =>
        [entry.title, entry.kind === 'chat' && entry.prompt, entry.kind !== 'inline' && entry.turn]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term)
      )
    : changes
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setQuery('')
        setExpanded(next ? changes[0]?.id : undefined)
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost" title={title} aria-label={title}>
          <History />
          <span className="hidden @xl/debug:inline">{title}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label={title}
        collisionPadding={8}
        className="w-[30rem] max-w-[90vw]"
        wheelScroll
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="flex max-h-[min(32rem,var(--radix-popover-content-available-height,32rem))] flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-border p-2">
            <span className="truncate text-xs font-medium" title={source.relativePath}>
              {source.relativePath}
            </span>
            <Button type="button" size="xs" variant="ghost" onClick={() => void openHistory()}>
              <History />
              {history}
            </Button>
          </div>
          {changes.length > 5 && (
            <div className="p-2 pb-1">
              <Input
                density="compact"
                type="search"
                value={query}
                aria-label={search}
                placeholder={search}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          )}
          <div className="scrollbar-sleek min-h-0 overflow-auto overscroll-contain p-1">
            {filtered.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">
                {t('editorAgent.noMatches', 'No matching changes')}
              </p>
            )}
            {filtered.map((entry) => {
              const { id, title: chat, timestamp } = entry
              const active = expanded === id
              const name =
                entry.kind === 'inline'
                  ? `${chat} · ${t('editorAgent.inline', 'Edit inline with AI')} · L${entry.line}`
                  : `${chat} · ${t('editorAgent.turn', 'Turn {{turn}}', { turn: entry.turn })}`
              const detail =
                entry.kind === 'chat'
                  ? entry.prompt
                  : entry.kind === 'closed'
                    ? t('editorAgent.closed', 'Closed chat')
                    : undefined
              const stats =
                entry.kind === 'chat' ? entry.file : entry.kind === 'closed' ? entry : null
              const jump = (target: NativeChatDiffTarget) => {
                if (
                  entry.kind === 'chat' &&
                  currentSourceFile(source) &&
                  getChatTurnDiffRecord(entry.record.tabId) === entry.record
                ) {
                  setOpen(false)
                  requestChatDiffReveal(entry.record.tabId, target, entry.key)
                }
              }
              return (
                <div key={id}>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-expanded={active}
                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setExpanded(active ? undefined : id)}
                    >
                      <ChevronRight
                        className={active ? 'size-3 shrink-0 rotate-90' : 'size-3 shrink-0'}
                      />
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate font-medium">{name}</span>
                        {detail && <span className="truncate text-muted-foreground">{detail}</span>}
                      </span>
                      {timestamp > 0 && (
                        <time
                          className="text-2xs tabular-nums text-muted-foreground"
                          title={uiDateTimeFormat(CHANGE_DATE).format(timestamp)}
                        >
                          {uiDateTimeFormat(CHANGE_TIME).format(timestamp)}
                        </time>
                      )}
                      {stats && (
                        <span className="shrink-0 font-mono tabular-nums">
                          <span className="text-chat-diff-added">+{stats.added}</span>{' '}
                          <span className="text-chat-diff-removed">−{stats.removed}</span>
                        </span>
                      )}
                    </button>
                    {entry.kind === 'chat' && (!active || !entry.file.edits.length) && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        title={reveal}
                        aria-label={reveal}
                        onClick={() => jump(entry.file.target)}
                      >
                        <CornerDownLeft />
                      </Button>
                    )}
                  </div>
                  {active && (
                    <Suspense fallback={null}>
                      {entry.kind === 'inline' ? (
                        <InlineDiff before={entry.before} after={entry.after} />
                      ) : entry.kind === 'closed' ? (
                        <ChatDiff patches={entry.patches} />
                      ) : (
                        <ChatDiff file={entry.file} fileLinkContext={null} onReveal={jump} />
                      )}
                    </Suspense>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

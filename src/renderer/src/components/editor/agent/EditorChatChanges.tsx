import { useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { requestChatDiffReveal } from '@/store/native-chat/chat-turn-diffs-focus'
import { chatChangeFileComparisonKey } from '@/store/native-chat/chat-turn-diffs-summary'
import {
  getChatTurnDiffRecord,
  useWorktreeChatTurnDiffRecords
} from '@/store/native-chat/chat-turn-diffs-store'
import { currentSourceFile, sameEditorHost, useEditorAgentViews } from './editor-agent-source'

export function EditorChatChanges({ viewId }: { viewId: string }) {
  const t = useTranslate()
  const source = useEditorAgentViews((state) => state.views.get(viewId))
  const records = useWorktreeChatTurnDiffRecords(source?.worktreeId ?? null)
  const tabs = useAppStore((state) => source && state.unifiedTabsByWorktree[source.worktreeId])
  const [open, setOpen] = useState(false)
  const turns = useMemo(() => {
    if (!source || !tabs) {
      return []
    }
    const path = chatChangeFileComparisonKey(source.filePath)
    const root = chatChangeFileComparisonKey(source.root)
    return records
      .flatMap((record) => {
        const context = record.fileLinkContext
        const tab = tabs.find((item) => item.id === record.tabId || item.entityId === record.tabId)
        if (
          !context ||
          !tab ||
          !sameEditorHost(source, tab.executionHostId) ||
          context.runtimeEnvironmentId !== source.environmentId ||
          context.worktreeId !== source.worktreeId ||
          chatChangeFileComparisonKey(context.worktreePath) !== root
        ) {
          return []
        }
        const base = context.pathBase ?? source.root
        return record.turnOrder.flatMap((key, index) => {
          const diff = record.turnDiffs.get(key)
          const file = diff?.files.find(
            (item) => chatChangeFileComparisonKey(item.path, base) === path
          )
          if (!file) {
            return []
          }
          const meta = record.turnMetaByKey.get(key)
          return [
            {
              record,
              key,
              file,
              title: tab.customLabel || tab.generatedLabel || tab.label,
              turn: meta?.turnNumber ?? index + 1,
              prompt: meta?.promptPreview,
              timestamp: meta?.timestamp ?? 0
            }
          ]
        })
      })
      .sort((a, b) => b.timestamp - a.timestamp || b.turn - a.turn)
  }, [source, tabs, records])
  if (!turns.length || !source) {
    return null
  }
  const title = t('editorAgent.changes', 'Agent changes ({{count}})', { count: turns.length })
  return (
    <Popover open={open} onOpenChange={setOpen}>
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
        className="w-80 max-w-[90vw]"
        wheelScroll
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="scrollbar-sleek max-h-[min(18rem,var(--radix-popover-content-available-height,18rem))] overflow-y-auto overscroll-contain p-1">
          {turns.map(({ record, key, file, title: chat, turn, prompt }) => (
            <button
              type="button"
              key={JSON.stringify([record.tabId, key])}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
              onClick={() => {
                setOpen(false)
                if (currentSourceFile(source) && getChatTurnDiffRecord(record.tabId) === record) {
                  requestChatDiffReveal(record.tabId, file.target, key)
                }
              }}
            >
              <span className="grid min-w-0">
                <span className="truncate font-medium">
                  {chat} · {t('editorAgent.turn', 'Turn {{turn}}', { turn })}
                </span>
                {prompt && <span className="truncate text-muted-foreground">{prompt}</span>}
              </span>
              <span className="shrink-0 font-mono tabular-nums">
                +{file.added} −{file.removed}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

import { useEffect, useMemo, useRef } from 'react'
import { ChevronLeft, ChevronRight, MessageSquare, Network } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { useWorktreeChatTurnDiffRecords } from '@/store/native-chat/chat-turn-diffs-store'
import { findChatDiffTabTitle } from '@/store/native-chat/chat-turn-diffs-focus'
import { useAppStore } from '@/store'
import { DiffLineCounts } from '../listing/diff-line-counts'
import { SourceControlFilterRow, SourceControlFilterToggle } from '../panel/file-filter-controls'
import { ChatChangeFileRow } from './ChatChangeFileRow'
import { ChatChangesTurnSection, formatChatTurnLabel } from './ChatChangesTurnSection'
import { ChatChangesHotspotMap } from './ChatChangesHotspotMap'
import { ChatDiffTimeline } from './ChatDiffTimeline'
import { buildConcurrentFileOverlap } from './concurrent-file-overlap-model'
import { ConcurrentFileOverlapPanel } from './ConcurrentFileOverlapPanel'

import { useChatChangesView } from './use-chat-changes-view'

export function ChatSessionChangesSection(props: Parameters<typeof useChatChangesView>[0]) {
  const t = useTranslate()
  const {
    record,
    hasChatTab,
    inlineFilterExpanded,
    setInlineFilterExpanded,
    filterQuery,
    handleFilterChange,
    viewMode,
    expandedFiles,
    toggleFile,
    foldOverrides,
    defaultOpenTurnKey,
    toggleTurnSection,
    rootPath,
    fileLinkContext,
    activeTurnKey,
    activeTurnIndex,
    activeTurnMeta,
    currentTurnFiles,
    sessionFiles,
    byTurnSections,
    timeline,
    timelineSelection,
    timelineSelectedTurnKey,
    handleTimelineSelect,
    handleOpenFile,
    handleReveal,
    selectMode,
    stepTurn,
    handleToggleCurrentTurnFile,
    handleRevealCurrentTurn,
    handleToggleSessionFile,
    handleRevealSession,
    resolvedChatTitle,
    normalizedFilter,
    hasAnyChanges,
    modeItems,
    emptyHint,
    showInlineFilter
  } = useChatChangesView(props)
  const byTurnListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const turnKey = timelineSelection.turnKey
    const section = turnKey
      ? byTurnListRef.current?.querySelector<HTMLElement>(
          `[data-turn-key="${CSS.escape(turnKey)}"]`
        )
      : null
    if (!section) {
      return
    }
    if (timelineSelection.focusSection) {
      section.scrollIntoView({ block: 'nearest', behavior: motionSafeScrollBehavior() })
      section.querySelector<HTMLElement>('button[aria-expanded]')?.focus({ preventScroll: true })
    }
  }, [timelineSelection])

  const records = useWorktreeChatTurnDiffRecords(props.worktreeId)
  const tabs = useAppStore((state) =>
    props.worktreeId ? state.unifiedTabsByWorktree[props.worktreeId] : undefined
  )
  const overlapRoot = props.worktreePath ?? rootPath
  const currentTabId = record?.tabId ?? null
  const currentSessionId = record?.sessionId ?? null
  const overlap = useMemo(
    () =>
      buildConcurrentFileOverlap({
        currentTabId,
        currentSessionId,
        records,
        rootPath: overlapRoot
      }),
    [currentTabId, currentSessionId, records, overlapRoot]
  )
  const renderFiles = (session: boolean) => (
    <div className="py-1">
      {(session ? sessionFiles : currentTurnFiles).map((file) => (
        <ChatChangeFileRow
          key={session ? file.path : `${activeTurnKey}:${file.path}`}
          file={file}
          rootPath={rootPath}
          fileLinkContext={fileLinkContext}
          expanded={
            (session || activeTurnKey !== null) &&
            expandedFiles.has(`${session ? 'session' : activeTurnKey}\0${file.path}`)
          }
          onToggle={session ? handleToggleSessionFile : handleToggleCurrentTurnFile}
          onOpenFile={handleOpenFile}
          onReveal={session ? handleRevealSession : handleRevealCurrentTurn}
        />
      ))}
    </div>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="chat-session-changes">
      <div
        className="flex flex-col gap-1.5 border-b border-border/70 px-3 py-2"
        data-testid="chat-session-changes-header"
      >
        {showInlineFilter && inlineFilterExpanded ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <SourceControlFilterRow
              filterQuery={filterQuery}
              filterExpanded={inlineFilterExpanded}
              onFilterQueryChange={handleFilterChange}
              onFilterExpandedChange={setInlineFilterExpanded}
            />
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            <MessageSquare aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span
              className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
              title={resolvedChatTitle}
            >
              {resolvedChatTitle}
            </span>
            {record && record.sessionSummary.fileCount > 0 ? (
              <DiffLineCounts
                added={record.sessionSummary.added}
                removed={record.sessionSummary.removed}
              />
            ) : null}
            {record?.worktreeId && record.sessionSummary.fileCount > 0 && (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={t('architecture.openImpact', 'Show change impact')}
                title={t('architecture.openImpact', 'Show change impact')}
                onClick={() =>
                  useAppStore.getState().openArchitecturePage({
                    worktreeId: record.worktreeId!,
                    tabId: record.tabId,
                    sessionId: record.sessionId,
                    turnKey: viewMode === 'current-turn' ? activeTurnKey : null
                  })
                }
              >
                <Network />
              </Button>
            )}
            {showInlineFilter ? (
              <SourceControlFilterToggle
                filterQuery={filterQuery}
                filterExpanded={inlineFilterExpanded}
                onFilterExpandedChange={setInlineFilterExpanded}
                embedded={false}
                className="size-5"
              />
            ) : null}
          </div>
        )}

        <SegmentedControl
          value={viewMode}
          ariaLabel={t('components.rightSidebar.chatChanges.viewModeLabel', 'Chat changes view')}
          layout="grid"
          size="xs"
          onValueChange={selectMode}
          options={modeItems.map((item) => ({
            value: item.id,
            label: item.label,
            testId: `chat-changes-mode-${item.id}`
          }))}
        />
      </div>

      {overlap.files.length > 0 ? (
        <ConcurrentFileOverlapPanel
          summary={overlap}
          getChatTitle={(tabId) => (tabs ? findChatDiffTabTitle(tabs, tabId) : null)}
        />
      ) : null}

      {!hasChatTab && !hasAnyChanges ? (
        <div className="flex flex-1 items-center justify-center px-4 py-8 text-center text-xs text-muted-foreground">
          {emptyHint ??
            t(
              'components.rightSidebar.chatChanges.noChatSession',
              'Open a chat tab to see files it changed.'
            )}
        </div>
      ) : !hasAnyChanges ? (
        <div className="flex flex-1 items-center justify-center px-4 py-8 text-center text-xs text-muted-foreground">
          {t(
            'components.rightSidebar.chatChanges.noChangesYet',
            'No file changes in this chat yet.'
          )}
        </div>
      ) : viewMode === 'current-turn' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {record && record.turnOrder.length > 1 && activeTurnMeta ? (
            <div className="flex min-w-0 items-center gap-1 border-b border-border/60 px-3 py-1 text-2xs text-muted-foreground">
              <span className="min-w-0 flex-1 truncate" title={activeTurnMeta.promptPreview}>
                {formatChatTurnLabel(t, activeTurnMeta.turnNumber, activeTurnMeta.promptPreview)}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-5 shrink-0"
                    disabled={activeTurnIndex <= 0}
                    aria-label={t(
                      'components.rightSidebar.chatChanges.previousTurn',
                      'Previous turn'
                    )}
                    onClick={() => stepTurn(-1)}
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {t('components.rightSidebar.chatChanges.previousTurn', 'Previous turn')}
                </TooltipContent>
              </Tooltip>
              <span className="shrink-0 tabular-nums">
                {activeTurnIndex + 1}/{record.turnOrder.length}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-5 shrink-0"
                    disabled={activeTurnIndex < 0 || activeTurnIndex >= record.turnOrder.length - 1}
                    aria-label={t('components.rightSidebar.chatChanges.nextTurn', 'Next turn')}
                    onClick={() => stepTurn(1)}
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {t('components.rightSidebar.chatChanges.nextTurn', 'Next turn')}
                </TooltipContent>
              </Tooltip>
            </div>
          ) : null}

          {currentTurnFiles.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              {normalizedFilter
                ? t('components.rightSidebar.chatChanges.noMatchingFiles', 'No matching files.')
                : t(
                    'components.rightSidebar.chatChanges.noChangesInTurn',
                    'No file changes in this turn.'
                  )}
            </div>
          ) : (
            renderFiles(false)
          )}
        </div>
      ) : viewMode === 'by-turn' ? (
        byTurnSections.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted-foreground">
            {t('components.rightSidebar.chatChanges.noMatchingFiles', 'No matching files.')}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {record && record.turnOrder.length > 0 ? (
              <>
                <ChatDiffTimeline
                  timeline={timeline}
                  rootPath={rootPath}
                  selectedTurnKey={timelineSelectedTurnKey}
                  canOpenFiles={fileLinkContext !== null}
                  onSelectTurn={handleTimelineSelect}
                  onReveal={handleReveal}
                  onOpenFile={handleOpenFile}
                />
                <ChatChangesHotspotMap
                  record={record}
                  filterQuery={filterQuery}
                  rootPath={rootPath}
                  tabId={record.tabId}
                  canOpen={fileLinkContext !== null}
                  onReveal={handleReveal}
                />
              </>
            ) : null}
            <div ref={byTurnListRef} className="divide-y divide-border/50">
              {byTurnSections.map((section) => {
                const isOpen =
                  Boolean(normalizedFilter) ||
                  (foldOverrides.get(section.turnKey) ?? section.turnKey === defaultOpenTurnKey)
                return (
                  <ChatChangesTurnSection
                    key={section.turnKey}
                    turnKey={section.turnKey}
                    turnNumber={section.turnNumber}
                    promptPreview={section.promptPreview}
                    files={section.files}
                    added={section.added}
                    removed={section.removed}
                    rootPath={rootPath}
                    fileLinkContext={fileLinkContext}
                    isOpen={isOpen}
                    expandedFiles={expandedFiles}
                    onToggleSection={toggleTurnSection}
                    onToggleFile={toggleFile}
                    onOpenFile={handleOpenFile}
                    onReveal={handleReveal}
                  />
                )
              })}
            </div>
          </div>
        )
      ) : sessionFiles.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-muted-foreground">
          {t('components.rightSidebar.chatChanges.noMatchingFiles', 'No matching files.')}
        </div>
      ) : (
        renderFiles(true)
      )}
    </div>
  )
}

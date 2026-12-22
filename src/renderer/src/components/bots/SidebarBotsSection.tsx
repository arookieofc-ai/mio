import React, { useMemo, useRef, useState } from 'react'
import { botRefKey } from '@/lib/bot-hosts'
import { WorktreeSidebarDropIndicator } from '@/components/sidebar/worktree-list/drag/WorktreeSidebarDropIndicator'
import { SidebarSectionHeader } from '@/components/sidebar/SidebarSectionHeader'
import { selectActiveBotGroupRoomId } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHomeWorkspaces, useBots } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import {
  folderWorkspaceKey,
  getActiveSidebarWorkspaceId
} from '../../../../shared/workspace/identity/workspace-scope'
import { botGroupMemberBots } from '../../../../shared/bots/bot-sidebar-entries'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { BotSidebarDragFrame, BotSidebarEntry, type BotSidebarEntryDrag } from './BotSidebarEntry'
import { BotGroupRow } from './BotGroupRow'
import { useBotGroupDelete } from './use-bot-group-delete'
import { findBotGroupRoom, type BotGroup } from '../../../../shared/bots/bot-group'
import { BotSidebarNewMenu } from './BotSidebarNewMenu'
import { useBotSidebarArrangement } from './use-bot-sidebar-arrangement'
import { BotSidebarHeaderTools } from './BotSidebarHeaderTools'

import {
  LazyBotFolderDialog,
  LazyBotGroupMembersDialog,
  LazyImportBotDialog,
  LazyNewBotDialog
} from './lazy-bot-dialogs'
import { BotCollapsedPreview, useBotPreviewFacts } from './BotCollapsedPreview'
import { summarizeBotPreview } from '../../../../shared/bots/bot-collapsed-preview'
import { BotSidebarSearchHost } from './BotSidebarSearch'
import { useBotCollapseAll } from './use-bot-collapse-all'
import { useBotSidebarSearch } from './use-bot-sidebar-search'
import { BotsCollapseAllButton } from './BotsCollapseAllButton'
import { useBotsSidebarReveal } from './bots-sidebar-reveal'
import { BotsRevealProvider } from './bots-sidebar-reveal-context'
import { SidebarBotsEmptyState } from './SidebarBotsEmptyState'
import { BotSidebarVirtualRows } from './BotSidebarVirtualRows'
import { BotFolderRow } from './BotFolderRow'
import { FolderMenuContext } from './BotFolderMenu'
import { useBotSidebarFoldering } from './use-bot-sidebar-foldering'
import { useBotSidebarReorder } from './use-bot-sidebar-reorder'
import { useReviewFolder } from './use-review-bot-folder'
import { useBotSidebarRename } from './use-bot-sidebar-rename'

/** Lists bots from this computer and paired servers in the sidebar. */
export function SidebarBotsSection({
  onOpenBot,
  reorderable = false,
  standalone = false,
  hidden = false
}: {
  onOpenBot: () => void
  reorderable?: boolean
  standalone?: boolean
  hidden?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const savedCollapsed = useAppStore((s) => s.collapsedGroups.has(BOTS_GROUP_KEY))
  const toggleCollapsedGroup = useAppStore((s) => s.toggleCollapsedGroup)
  const activeWorkspaceId = useAppStore((s) =>
    s.activeView === 'tasks' ||
    s.activeView === 'activity' ||
    selectActiveBotGroupRoomId(s) !== null
      ? null
      : getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )
  const groups = useBotGroups()
  const folderWorkspaces = useBotHomeWorkspaces(bots, groups)
  const activeRoomId = useAppStore(selectActiveBotGroupRoomId)
  const activeGroupId = activeRoomId ? findBotGroupRoom(groups, activeRoomId)?.group.id : null
  const deleteGroup = useBotGroupDelete()
  const [newBotOpen, setNewBotOpen] = useState(false)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const openNewBot = (): void => {
    setNewMenuOpen(false)
    setNewBotOpen(true)
  }
  const [importOpen, setImportOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<BotGroup | 'new' | null>(null)
  // Bots and groups share one list and one order; the folded header shows bots only.
  const savedEntries = useMemo(
    () => getHostKeyedBotSidebarEntries(bots, groups, folderWorkspaces),
    [bots, groups, folderWorkspaces]
  )
  const entries = useBotSidebarArrangement(savedEntries)
  const listRef = useRef<HTMLDivElement>(null)
  // Search shows the list in place and nothing drags while it is open. Its toggle lives only in the
  // unfolded header, so a search always starts unfolded.
  const search = useBotSidebarSearch({ listRef, savedEntries, onOpenBot, standalone })
  const searchOpen = search.open
  const manualOrder = useAppStore((s) => s.botSidebarView.sortBy === 'manual')
  // Any sort can be dragged: a positional drop outside Manual switches the sort to Manual.
  const draggable = !searchOpen
  const {
    layout: folderLayout,
    grouped,
    rowEntries,
    rowIds,
    selection,
    folderAction,
    setFolderAction,
    clearSelection,
    revealFolder,
    menu: folderMenu,
    drag: folderDrag
  } = useBotSidebarFoldering({
    entries,
    savedEntries,
    manualOrder,
    listRef,
    activeWorkspaceId,
    activeGroupId
  })
  const previewRows = useMemo(
    () =>
      (grouped?.all ?? entries).flatMap((entry) =>
        entry.kind === 'bot' ? [{ bot: entry.bot, home: entry.home }] : []
      ),
    [entries, grouped]
  )
  const hasEntries = savedEntries.length > 0
  const cardHidden = useAppStore((s) => s.settings?.botsOnboardingCardHidden === true)
  // Folds even while empty, so the onboarding card can be put away. A fold landing mid-search
  // (another writer) still leaves the results showing until the search ends.
  const collapsed = !standalone && savedCollapsed && !searchOpen
  // The + menu unmounts with the folded header's controls; a fold it didn't see must not reopen it on unfold.
  if (collapsed && newMenuOpen) {
    setNewMenuOpen(false)
  }
  const collapseAll = useBotCollapseAll(entries, savedEntries)
  const facts = useBotPreviewFacts(previewRows)
  const preview = summarizeBotPreview(facts)
  const permissions = useMemo(
    () =>
      new Set(
        facts.filter((fact) => fact.status === 'permission').map((fact) => botRefKey(fact.bot))
      ),
    [facts]
  )
  const reviewFolder = useReviewFolder(onOpenBot)
  // Bots reorder through the project-group header drag: one root bucket, each bot's order saved on its host.
  const drag = useBotSidebarReorder(entries, listRef, draggable, manualOrder, folderDrag, rowIds)
  const listShown = !collapsed && rowEntries.length > 0
  const reveal = useBotsSidebarReveal(
    listRef,
    listShown,
    savedEntries,
    search.endForReveal,
    standalone
  )
  const savedIds = useMemo(() => new Set(savedEntries.map((entry) => entry.id)), [savedEntries])
  const { revealId, handleRenameFromPreview, renameProps } = useBotSidebarRename(
    listRef,
    entries,
    reveal,
    collapsed
  )
  const toggleBots = (): void => {
    if (!search.endForFold()) {
      toggleCollapsedGroup(BOTS_GROUP_KEY)
    }
  }
  const collapseLabel = collapsed
    ? t('bots.section.expand', 'Expand Bots')
    : t('bots.section.collapse', 'Collapse Bots')

  return (
    <FolderMenuContext.Provider value={folderMenu}>
      {/* The sidebar's SidebarBotsSplit owns this section's height cap. While searching it fills the
          held split, so the search area can center an empty result. */}
      <div
        className={cn('flex min-h-0 flex-col', standalone && 'flex-1', searchOpen && 'grow')}
        hidden={hidden}
        data-sidebar-bots-pane={standalone ? '' : undefined}
      >
        {/* Each folded face is a button of its own above the shared fold button. */}
        <SidebarSectionHeader
          customizeSection={standalone ? undefined : 'bots'}
          title={t('bots.section.title', 'Bots')}
          sectionId="bots"
          reorderable={reorderable}
          fold={
            standalone
              ? undefined
              : {
                  collapsed,
                  label: t(
                    'bots.section.summary',
                    '{{action}}, {{total}} bots, {{attention}} need you, {{unread}} unread, {{working}} working',
                    {
                      action: collapseLabel,
                      total: preview.total,
                      attention: preview.attention,
                      unread: preview.unread,
                      working: preview.working
                    }
                  ),
                  tooltip: collapseLabel,
                  onToggle: toggleBots
                }
          }
          titleAccessory={
            !collapsed && collapseAll && !searchOpen ? (
              <BotsCollapseAllButton collapseAll={collapseAll} />
            ) : null
          }
          summary={
            collapsed ? (
              <BotCollapsedPreview
                facts={facts}
                onOpenBot={onOpenBot}
                onRenameBot={handleRenameFromPreview}
              />
            ) : null
          }
          actions={
            collapsed ? null : (
              <>
                {hasEntries ? (
                  <BotSidebarHeaderTools
                    searchOpen={searchOpen}
                    searchButtonRef={search.buttonRef}
                    onToggleSearch={search.toggleOpen}
                  />
                ) : null}
                <BotSidebarNewMenu
                  open={newMenuOpen}
                  onOpenChange={setNewMenuOpen}
                  canCreateGroup={bots.length >= 2}
                  onNewBot={openNewBot}
                  onImport={() => setImportOpen(true)}
                  onNewGroup={() => setEditingGroup('new')}
                  onNewFolder={() => setFolderAction({ kind: 'new', keys: [] })}
                />
              </>
            )
          }
        />
        <BotSidebarSearchHost
          open={searchOpen}
          regionRef={search.regionRef}
          panel={{
            entries,
            allEntries: savedEntries,
            bots,
            onSelect: search.select,
            onSupersede: search.supersede,
            onCancel: search.cancel
          }}
        >
          <BotsRevealProvider value={reveal}>
            <div
              ref={listRef}
              data-bot-sidebar-list=""
              className={cn(
                'bot-sidebar-scrollbar relative flex min-h-0 flex-col overflow-y-auto overscroll-y-contain [overflow-anchor:none]',
                rowEntries.length > 0 && 'pb-1 px-1',
                collapsed && 'hidden'
              )}
            >
              {/* A room kept after its last bot went still lists, so it can be opened or deleted. */}
              {savedEntries.length > 0 && entries.length === 0 && rowEntries.length === 0 ? (
                collapsed ? null : (
                  <div className="px-4 text-xs text-muted-foreground">
                    {t('bots.options.allHidden', 'All bots are paused and hidden.')}
                  </div>
                )
              ) : entries.length === 0 && rowEntries.length === 0 ? (
                collapsed || cardHidden ? null : (
                  <SidebarBotsEmptyState onNewBot={openNewBot} />
                )
              ) : collapsed ? null : (
                <>
                  <BotSidebarVirtualRows
                    entries={rowEntries}
                    draggingId={drag.state.draggingGroupId}
                    revealId={revealId}
                    renderEntry={(entry, index) => {
                      const entryDrag: BotSidebarEntryDrag | undefined = draggable
                        ? {
                            index,
                            dragging: drag.state.draggingGroupId === entry.id,
                            settling: drag.state.draggingGroupId !== null,
                            offset: drag.offsets?.get(entry.id) ?? 0,
                            onPointerDown: (event) => drag.onHandlePointerDown(event, entry.id)
                          }
                        : undefined
                      if (entry.kind === 'folder') {
                        return (
                          <BotSidebarDragFrame id={entry.id} drag={entryDrag}>
                            <BotFolderRow
                              row={entry}
                              permissions={permissions}
                              onReview={(review) => {
                                void reviewFolder(review)
                              }}
                              filtered={entry.folder.keys.some((key) => savedIds.has(key))}
                              showFilterHint={entries.length > 0}
                              dragging={drag.state.draggingGroupId === entry.id}
                            />
                          </BotSidebarDragFrame>
                        )
                      }
                      const wrap = (child: React.ReactNode) =>
                        grouped?.byKey.has(entry.id) ? <div className="pl-3">{child}</div> : child
                      return entry.kind === 'group'
                        ? wrap(
                            <BotSidebarDragFrame id={entry.id} drag={entryDrag}>
                              <BotGroupRow
                                group={entry.group}
                                home={entry.home}
                                members={botGroupMemberBots(entry.group, bots)}
                                isActive={activeGroupId === entry.group.id}
                                onOpen={onOpenBot}
                                onManageMembers={() => setEditingGroup(entry.group)}
                                onDelete={() => void deleteGroup(entry.group)}
                                dragHandle={draggable}
                                selection={selection(entry)}
                                {...renameProps(entry.id)}
                              />
                            </BotSidebarDragFrame>
                          )
                        : wrap(
                            <BotSidebarEntry
                              bot={entry.bot}
                              home={entry.home}
                              isActive={activeWorkspaceId === folderWorkspaceKey(entry.home.id)}
                              onOpen={onOpenBot}
                              drag={entryDrag}
                              selection={selection(entry)}
                              {...renameProps(entry.id)}
                            />
                          )
                    }}
                  />
                  {!grouped &&
                  drag.state.draggingGroupId !== null &&
                  drag.state.dropIndicatorY !== null ? (
                    <WorktreeSidebarDropIndicator y={drag.state.dropIndicatorY} />
                  ) : null}
                </>
              )}
            </div>
          </BotsRevealProvider>
        </BotSidebarSearchHost>
        {newBotOpen ? (
          <LazyNewBotDialog
            open={newBotOpen}
            onOpenChange={setNewBotOpen}
            onCreated={onOpenBot}
            onImport={() => setImportOpen(true)}
          />
        ) : null}
        {importOpen ? (
          <LazyImportBotDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            onCreated={onOpenBot}
          />
        ) : null}
        {editingGroup ? (
          <LazyBotGroupMembersDialog
            group={editingGroup === 'new' ? undefined : editingGroup}
            onClose={() => setEditingGroup(null)}
          />
        ) : null}
        {folderAction ? (
          <LazyBotFolderDialog
            action={folderAction}
            layout={folderLayout}
            entries={savedEntries}
            onClose={() => setFolderAction(null)}
            onSaved={(id) => {
              if (folderAction.kind === 'new') {
                clearSelection()
              }
              revealFolder(id)
              setFolderAction(null)
            }}
          />
        ) : null}
      </div>
    </FolderMenuContext.Provider>
  )
}

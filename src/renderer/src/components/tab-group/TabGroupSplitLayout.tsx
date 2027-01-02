import type { TabGroupLayoutNode } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { hasVisibleLayoutGroup } from '@/app-shell/sidebar-chat-dock'
import { TabGroupSplitNodeTree } from './TabGroupSplitNodeTree'
import { WorkspaceTabDragLayer } from './WorkspaceTabDragLayer'
import { BotHomeChat } from '../bots/BotHomeChat'
import { EditorEmptyWorkspaceStage } from './landing/EditorEmptyWorkspaceStage'

/** Compose main-window chrome around the shared drag scope/tree; other hosts supply their own chrome. */
export default function TabGroupSplitLayout({
  layout,
  worktreeId,
  focusedGroupId,
  hiddenGroupId = null,
  isWorktreeActive
}: {
  layout: TabGroupLayoutNode
  worktreeId: string
  focusedGroupId?: string
  hiddenGroupId?: string | null
  isWorktreeActive: boolean
}): React.JSX.Element {
  const hasCenterGroups = hasVisibleLayoutGroup(layout, hiddenGroupId)
  return (
    <WorkspaceTabDragLayer worktreeId={worktreeId} enabled={isWorktreeActive}>
      {({ isTabDragActive, hoveredTabInsertion, setDragRootNode }) => (
        /* Keep the 4px drag strip outside resize panes to align the 36px header; the wrapper owns the single sidebar seam. */
        <div
          ref={setDragRootNode}
          className="workspace-sidebar-seam flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden border-l border-border"
        >
          <div
            className="workspace-tab-drag-strip h-[4px] shrink-0 bg-tab-bar"
            data-terminal-focus-release-surface="true"
          />
          <div className="flex flex-1 min-w-0 min-h-0 overflow-hidden">
            {hasCenterGroups ? (
              <TabGroupSplitNodeTree
                layout={layout}
                worktreeId={worktreeId}
                focusedGroupId={focusedGroupId}
                hiddenGroupId={hiddenGroupId}
                isWorktreeActive={isWorktreeActive}
                isTabDragActive={isTabDragActive}
                hoveredTabInsertion={hoveredTabInsertion}
              />
            ) : (
              <EditorEmptyWorkspaceStage worktreeId={worktreeId} />
            )}
          </div>
          {isWorktreeActive ? <BotHomeChat workspaceId={worktreeId} /> : null}
        </div>
      )}
    </WorkspaceTabDragLayer>
  )
}

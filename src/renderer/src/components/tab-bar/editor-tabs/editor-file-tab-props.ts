import type { GitFileStatus } from '../../../../../shared/git/status/git-status-types'
import type { OpenFile } from '../../../store/slices/editor/types/open-file'
import type { TabDragItemData } from '../../tab-group/drag/tab-drag-data'
import type { DropIndicator } from '../strip/drop-indicator'

export type EditorFileTabActions = {
  file: OpenFile & { tabId?: string }
  isPinned: boolean
  hasTabsToRight: boolean
  hasTabsToLeft: boolean
  tabCount: number
  onActivate: () => void
  onClose: () => void
  onCloseOthers: () => void
  onCloseToRight: () => void
  onCloseToLeft: () => void
  onCloseSplitPane?: () => void
  onCloseAll: () => void
  onTogglePin: () => void
}

export type EditorFileTabProps = EditorFileTabActions & {
  isActive: boolean
  gitStatus: GitFileStatus | null
  onMakePermanent?: () => void
  dragData: TabDragItemData
  dropIndicator?: DropIndicator
  includeTopTabBorder?: boolean
}

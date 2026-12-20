import type React from 'react'
import { ContextMenuContent } from '@/components/ui/context-menu'
import { MoveToBotFolder } from './BotFolderMenu'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

/** The selection's context menu; folder placement is the batch action every bot and group shares. */
export function BotBatchContextMenuContent({
  entries
}: {
  entries: readonly BotSidebarSelectionEntry[]
}): React.JSX.Element {
  return (
    <ContextMenuContent className="w-52">
      <MoveToBotFolder keys={entries.map((entry) => entry.id)} />
    </ContextMenuContent>
  )
}

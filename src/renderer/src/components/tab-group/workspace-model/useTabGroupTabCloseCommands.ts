import { useMemo } from 'react'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { useAppStore } from '@/store/index'
import { closeTabSelection } from './close-tab-selection'

export function useTabGroupTabCloseCommands({ worktreeId }: { worktreeId: string }) {
  return useMemo(
    () => ({
      closeItem: (tabId: string, opts?: { skipEmptyCheck?: boolean }) => {
        dispatchWorkspaceTabCommand({
          type: 'close',
          target: { kind: 'tab', worktreeId, tabId },
          ...opts
        })
      },
      closeMany: (tabIds: string[]) => {
        closeTabSelection(useAppStore.getState(), worktreeId, tabIds, (tabId) => {
          dispatchWorkspaceTabCommand({
            type: 'close',
            target: { kind: 'tab', worktreeId, tabId },
            bulk: true
          })
        })
      }
    }),
    [worktreeId]
  )
}

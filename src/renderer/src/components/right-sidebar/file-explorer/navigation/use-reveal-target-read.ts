import { useCallback, useRef, useState } from 'react'
import type { ExplorerDirState } from '@/store/slices/editor/explorer/explorer-dir-state'
import type { DirCache } from '../tree/file-explorer-types'
import { getExplorerDisplayDepth } from './file-explorer-display-root'

type RevealRequest = ExplorerDirState['pendingExplorerReveal']

type RevealTargetReadInputs = {
  dirCache: Record<string, DirCache>
  loadDir: (dirPath: string, depth: number, options?: { force?: boolean }) => Promise<boolean>
  worktreePath: string | null
}

/** Re-reads a parent once so a rename's refreshed row can win over the folder fallback. */
export function useRevealTargetRead(
  request: RevealRequest,
  { dirCache, loadDir, worktreePath }: RevealTargetReadInputs
): (parentDirPath: string, targetPath: string) => boolean {
  const checkingRef = useRef<RevealRequest>(null)
  const [checkedRequest, setCheckedRequest] = useState<RevealRequest>(null)

  return useCallback(
    (parentDirPath, targetPath) => {
      if (dirCache[parentDirPath]?.children.some((row) => row.path === targetPath)) {
        return true
      }
      if (checkedRequest === request) {
        return true
      }
      if (checkingRef.current !== request) {
        checkingRef.current = request
        // A rename can rekey the active tab before its directory refresh reaches the tree.
        void loadDir(parentDirPath, getExplorerDisplayDepth(worktreePath, parentDirPath) - 1, {
          force: true
        }).then(() => {
          if (checkingRef.current === request) {
            setCheckedRequest(request)
          }
        })
      }
      return false
    },
    [checkedRequest, dirCache, loadDir, request, worktreePath]
  )
}

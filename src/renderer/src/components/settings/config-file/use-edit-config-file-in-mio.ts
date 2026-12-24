import { useCallback, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import { floatingWorkspaceUnavailableReason } from '@/components/floating-terminal/workspace/floating-workspace-availability'
import { useAppStore } from '@/store/index'
import { revealFloatingWorkspacePanel } from '../../floating-terminal/workspace/floating-workspace-panel-reveal'

/** Opens one of Mio's own config files in the floating workspace. `prepare` makes sure it exists. */
export function useEditConfigFileInMio(): (
  fileName: string,
  prepare: () => Promise<string | null>
) => Promise<void> {
  const revealFrameRef = useRef<number | null>(null)
  const cancelReveal = useCallback((): void => {
    if (revealFrameRef.current !== null) {
      cancelAnimationFrame(revealFrameRef.current)
      revealFrameRef.current = null
    }
  }, [])
  useEffect(() => cancelReveal, [cancelReveal])

  return useCallback(
    async (fileName, prepare) => {
      // The editor opens in the floating workspace, which a browser tab cannot host.
      const unavailable = floatingWorkspaceUnavailableReason()
      if (unavailable) {
        toast.info(unavailable)
        return
      }
      const filePath = await prepare()
      if (!filePath) {
        return
      }
      const state = useAppStore.getState()
      const existingFile = state.openFiles.find(
        (file) => file.filePath === filePath && file.worktreeId === FLOATING_TERMINAL_WORKTREE_ID
      )
      if (existingFile && !existingFile.isDirty) {
        // Reopen clean error tabs so a prior failed read can retry.
        state.closeFile(existingFile.id)
      }
      await state.openFile(
        {
          filePath,
          relativePath: fileName,
          worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
          language: detectLanguage(fileName),
          mode: 'edit',
          runtimeEnvironmentId: null
        },
        { preview: false, suppressActiveRuntimeFallback: true }
      )
      if (state.settings?.floatingTerminalEnabled !== true) {
        await state.updateSettings({ floatingTerminalEnabled: true })
      }
      cancelReveal()
      revealFrameRef.current = requestAnimationFrame(() => {
        revealFrameRef.current = null
        revealFloatingWorkspacePanel(useAppStore.getState())
      })
    },
    [cancelReveal]
  )
}

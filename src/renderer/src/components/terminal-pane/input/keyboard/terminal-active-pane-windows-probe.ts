import { useAppStore } from '@/store/index'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import {
  isTerminalPaneLocalWindowsConpty,
  isTerminalPaneWindowsCmdPrompt
} from '../../host-state/terminal-pane-local-windows-conpty'
import type { KeyboardHandlersDeps } from './terminal-keyboard-dependencies'

type ProbeArgs = Pick<
  KeyboardHandlersDeps,
  'worktreeId' | 'tabId' | 'managerRef' | 'paneTransportsRef' | 'paneCwdRef' | 'fallbackCwd'
> & { isWindows: boolean }

export function createActivePaneWindowsProbes({
  isWindows,
  worktreeId,
  tabId,
  managerRef,
  paneTransportsRef,
  paneCwdRef,
  fallbackCwd
}: ProbeArgs): {
  isLocalWindowsConptyPane: () => boolean
  isWindowsCmdPromptPane: (isActivePaneWindowsTerminalHost: () => boolean) => boolean
} {
  const probeBase = () => ({
    isWindows,
    userAgent: navigator.userAgent,
    state: useAppStore.getState(),
    worktreeId,
    tabId,
    paneCwd: paneCwdRef.current,
    fallbackCwd
  })
  const activePane = () => {
    const manager = managerRef.current
    return manager?.getActivePane() ?? manager?.getPanes()[0]
  }
  const isLocalWindowsConptyPane = (): boolean => {
    const pane = activePane()
    if (!pane) {
      return false
    }
    return isTerminalPaneLocalWindowsConpty({
      ...probeBase(),
      paneId: pane.id,
      transport: paneTransportsRef.current.get(pane.id) ?? null
    })
  }
  const isWindowsCmdPromptPane = (isActivePaneWindowsTerminalHost: () => boolean): boolean => {
    const pane = activePane()
    if (!pane) {
      return false
    }
    return isTerminalPaneWindowsCmdPrompt({
      ...probeBase(),
      paneId: pane.id,
      transport: paneTransportsRef.current.get(pane.id) ?? null,
      paneKey: makePaneKey(tabId, pane.leafId),
      isAlternateBuffer: pane.terminal.buffer.active.type === 'alternate',
      isWindowsTerminalHost: isActivePaneWindowsTerminalHost()
    })
  }
  return { isLocalWindowsConptyPane, isWindowsCmdPromptPane }
}

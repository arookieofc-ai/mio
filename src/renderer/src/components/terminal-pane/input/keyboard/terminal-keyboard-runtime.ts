import type { IDisposable } from '@xterm/xterm'
import type { KeyboardHandlersDeps } from './terminal-keyboard-dependencies'
import { TERMINAL_KITTY_SHIFT_ENTER_INPUT } from '../../../../../../shared/terminal/protocol/input-modes/terminal-modified-enter-encoding'
import type { KeybindingPlatform } from '../../../../../../shared/keybindings/types'
import { getLayoutCharacterForCode } from '@/lib/keyboard-layout/layout-base-character'
import { createOptionKeyLocationTracker } from '@/lib/keyboard-layout/option-key-location-state'
import { createTerminalOptionKittyReleaseTracker } from './terminal-option-kitty-release'
import {
  createTerminalImeDeferredNewlineSender,
  createTerminalImeModifiedEnterChordOwner,
  getTerminalImeModifiedEnterKind
} from '../ime/terminal-ime-deferred-newline'
import { createTerminalImeDeferredChordSender } from '../ime/terminal-ime-deferred-chord'
import {
  sendCapturedTerminalInput,
  requestCapturedTerminalReconfirmation,
  type TerminalCapturedInputBinding
} from '../paste/terminal-captured-input-dispatch'
import { recordTerminalUserInputForLeaf } from '../terminal-input-activity'
import { useAppStore } from '@/store/index'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { resolveWindowsShiftEnterEncodingForPane } from './terminal-windows-shift-enter'
import { hasCtrlEnterCsiUAuthorityForPane } from './terminal-ctrl-enter'
import { titleHasExplicitAgentIdentity } from '../../titles/title-agent-identity'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { resolveTerminalInputHostPlatform } from '../terminal-input-host-platform'
import { createActivePaneWindowsProbes } from './terminal-active-pane-windows-probe'
import { keyboardEventBelongsToScope } from './terminal-keyboard-scope'
import { isEditableTarget } from './terminal-keyboard-shortcut-matching'
import { resolveTerminalShortcutAction as resolveTerminalKeyboardShortcutAction } from './terminal-shortcut-policy'
import { createTerminalNativeOnlyShortcutTracker } from './terminal-native-only-shortcut'

type RuntimeOptions = Pick<
  KeyboardHandlersDeps,
  | 'tabId'
  | 'worktreeId'
  | 'keyboardScopeRef'
  | 'managerRef'
  | 'paneTransportsRef'
  | 'panePtyBindingsRef'
  | 'paneCwdRef'
  | 'fallbackCwd'
  | 'macOptionAsAltRef'
  | 'paneKittyKeyboardModesRef'
  | 'keybindings'
> &
  Required<Pick<KeyboardHandlersDeps, 'terminalShortcutPolicy'>> & {
    isMac: boolean
    isWindows: boolean
    shortcutPlatform: KeybindingPlatform
  }

export function createTerminalKeyboardRuntime(options: RuntimeOptions) {
  const {
    tabId,
    worktreeId,
    isMac,
    isWindows,
    shortcutPlatform,
    keyboardScopeRef,
    managerRef,
    paneTransportsRef,
    panePtyBindingsRef,
    paneCwdRef,
    fallbackCwd,
    macOptionAsAltRef,
    paneKittyKeyboardModesRef,
    keybindings,
    terminalShortcutPolicy
  } = options
  const optionKeyLocations = createOptionKeyLocationTracker()
  const optionKittyReleases = createTerminalOptionKittyReleaseTracker()
  const heldImeEnterModifiers = new Set<'shift' | 'ctrl'>()
  const terminalImeEnterModifierKeydowns = new Set<'shift' | 'ctrl'>()
  const nativeOnlyShortcutTracker = createTerminalNativeOnlyShortcutTracker()
  const deferredNewlineSender = createTerminalImeDeferredNewlineSender()
  const deferredChordSender = createTerminalImeDeferredChordSender()
  const modifiedEnterChordOwner = createTerminalImeModifiedEnterChordOwner()
  const observedEnterKeydownTimeStamps = new Map<string, number[]>()

  const reconcileHeldImeEnterModifiers = (event: KeyboardEvent, preserve = false): void => {
    for (const [kind, pressed] of [
      ['shift', event.getModifierState('Shift')],
      ['ctrl', event.getModifierState('Control')]
    ] as const) {
      const belongs =
        preserve &&
        modifiedEnterChordOwner.absorb({ kind, code: event.code, timeStamp: event.timeStamp })
      if (!pressed && !belongs && heldImeEnterModifiers.delete(kind)) {
        modifiedEnterChordOwner.release({ kind, code: event.code, timeStamp: event.timeStamp })
      }
    }
  }
  const getHeldImeEnterModifier = () =>
    heldImeEnterModifiers.size === 1 ? (heldImeEnterModifiers.values().next().value ?? null) : null
  const getImeEnterModifier = (event: KeyboardEvent) => {
    const kind = getTerminalImeModifiedEnterKind(event)
    if (kind || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
      return kind
    }
    return getHeldImeEnterModifier()
  }
  const getModifiedEnterChord = (event: KeyboardEvent) => {
    const kind = getImeEnterModifier(event)
    return kind ? { kind, code: event.code, timeStamp: event.timeStamp } : null
  }
  const onModifierDown = (event: KeyboardEvent): void => {
    reconcileHeldImeEnterModifiers(event, event.key === 'Enter' && event.keyCode === 13)
    optionKeyLocations.keyDown(event)
    if (isWindows && (event.key === 'Shift' || event.key === 'Control')) {
      const manager = managerRef.current
      const scope = keyboardScopeRef.current
      const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
      if (
        pane &&
        (!scope || keyboardEventBelongsToScope(event, scope)) &&
        !isEditableTarget(event.target)
      ) {
        const kind = event.key === 'Shift' ? 'shift' : 'ctrl'
        heldImeEnterModifiers.add(kind)
        terminalImeEnterModifierKeydowns.add(kind)
      }
    }
  }
  const windowsProbes = createActivePaneWindowsProbes({
    isWindows,
    worktreeId,
    tabId,
    managerRef,
    paneTransportsRef,
    paneCwdRef,
    fallbackCwd
  })
  const isLocalWindowsConptyPane = windowsProbes.isLocalWindowsConptyPane
  const isWindowsCmdPromptPane = (): boolean =>
    windowsProbes.isWindowsCmdPromptPane(isActivePaneWindowsTerminalHost)
  const getActivePaneWindowsShiftEnterEncoding = () => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    if (!pane) {
      return 'alt-enter' as const
    }
    const state = useAppStore.getState()
    const paneKey = makePaneKey(tabId, pane.leafId)
    return resolveWindowsShiftEnterEncodingForPane(
      state,
      paneKey,
      isLocalWindowsConptyPane() ? state.runtimePaneTitlesByTabId[tabId]?.[pane.id] : undefined
    )
  }
  const isActivePaneWindowsTerminalHost = (): boolean => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    return (
      resolveTerminalInputHostPlatform({
        clientPlatform: shortcutPlatform,
        state: useAppStore.getState(),
        statuses: readRuntimeStatuses(),
        worktreeId,
        transport: pane ? (paneTransportsRef.current.get(pane.id) ?? null) : null
      }) === 'win32'
    )
  }
  const getKittyKeyboardFlagsActivePane = (): number => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    return pane ? (paneKittyKeyboardModesRef?.current.get(pane.id)?.flags ?? 0) : 0
  }
  const getModifyOtherKeysActivePane = (): number => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    return pane ? (paneKittyKeyboardModesRef?.current.get(pane.id)?.modifyOtherKeys ?? 0) : 0
  }
  const hasActivePaneCtrlEnterCsiUAuthority = (): boolean => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    if (!pane) {
      return false
    }
    const state = useAppStore.getState()
    return hasCtrlEnterCsiUAuthorityForPane(
      state,
      makePaneKey(tabId, pane.leafId),
      isLocalWindowsConptyPane() ? state.runtimePaneTitlesByTabId[tabId]?.[pane.id] : undefined
    )
  }
  const isActivePaneNonAgentFullScreen = (): boolean => {
    const manager = managerRef.current
    const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
    if (pane?.terminal.buffer.active.type !== 'alternate') {
      return false
    }
    const state = useAppStore.getState()
    const paneKey = makePaneKey(tabId, pane.leafId)
    const foreground = state.paneForegroundAgentByPaneKey[paneKey]
    if (foreground?.agent && !foreground.shellForeground) {
      return false
    }
    const hookRow = state.agentStatusByPaneKey.get(paneKey)
    if (hookRow && hookRow.state !== 'done') {
      return false
    }
    if (isTuiAgent(state.agentLaunchConfigByPaneKey[paneKey]?.identity?.agentType)) {
      return false
    }
    return !titleHasExplicitAgentIdentity(state.runtimePaneTitlesByTabId[tabId]?.[pane.id] ?? '')
  }
  const resolveShortcutEvent = (
    event: Parameters<typeof resolveTerminalKeyboardShortcutAction>[0]
  ) =>
    resolveTerminalKeyboardShortcutAction(
      event,
      isMac,
      macOptionAsAltRef.current,
      optionKeyLocations.get(),
      isWindows,
      keybindings,
      isLocalWindowsConptyPane,
      getKittyKeyboardFlagsActivePane,
      getLayoutCharacterForCode,
      getActivePaneWindowsShiftEnterEncoding,
      isActivePaneWindowsTerminalHost,
      terminalShortcutPolicy,
      hasActivePaneCtrlEnterCsiUAuthority,
      getModifyOtherKeysActivePane,
      isActivePaneNonAgentFullScreen,
      isWindowsCmdPromptPane
    )
  const createCapturedInputSender = (pane: { id: number; leafId: string }, data: string) => {
    const capturedTransport = paneTransportsRef.current.get(pane.id)
    const capturedPtyId = capturedTransport?.getPtyId() ?? null
    const capturedBinding = panePtyBindingsRef.current.get(pane.id) as
      | (IDisposable & TerminalCapturedInputBinding)
      | undefined
    return (overrideData = data) => {
      const currentManager = managerRef.current
      const sent = sendCapturedTerminalInput({
        targetPaneMounted:
          currentManager
            ?.getPanes()
            .some((candidate) => candidate.id === pane.id && candidate.leafId === pane.leafId) ===
          true,
        currentTransport: paneTransportsRef.current.get(pane.id),
        capturedTransport,
        capturedPtyId,
        data: overrideData,
        onAccepted: () => {
          if (panePtyBindingsRef.current.get(pane.id) === capturedBinding) {
            capturedBinding?.markShortcutTerminalInputSent?.()
          }
        }
      })
      if (sent) {
        recordTerminalUserInputForLeaf(tabId, pane.leafId)
        if (overrideData === TERMINAL_KITTY_SHIFT_ENTER_INPUT) {
          requestCapturedTerminalReconfirmation(
            panePtyBindingsRef.current.get(pane.id),
            capturedBinding
          )
        }
      }
    }
  }
  return {
    optionKeyLocations,
    optionKittyReleases,
    heldImeEnterModifiers,
    terminalImeEnterModifierKeydowns,
    nativeOnlyShortcutTracker,
    deferredNewlineSender,
    deferredChordSender,
    modifiedEnterChordOwner,
    observedEnterKeydownTimeStamps,
    reconcileHeldImeEnterModifiers,
    getImeEnterModifier,
    getModifiedEnterChord,
    onModifierDown,
    resolveShortcutEvent,
    createCapturedInputSender
  }
}

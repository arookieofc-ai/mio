import { computeActiveTerminalKeyboardLift } from '../terminal/keyboard/terminal-keyboard-avoidance-lift'
import {
  terminalPaneDirection,
  terminalPaneKeyboardLayout
} from '../terminal/session/pane-layout/mobile-terminal-pane-layout'
import { useWindowDimensions } from 'react-native'
import { TerminalPaneView } from '../terminal/session/pane-layout/TerminalPaneView'
import { MountedTerminalPanes } from '../terminal/session/pane-layout/mounted-terminal-lru'
import type { MobileSessionController } from './use-mobile-session-controller'

export function MobileSessionTerminalPanes({
  controller,
  paneFrame,
  keyboardLift,
  activeTerminalKeyboardLift,
  onOpenUrl
}: {
  controller: MobileSessionController
  paneFrame: { width: number; height: number }
  keyboardLift: number
  activeTerminalKeyboardLift: number
  onOpenUrl: (handle: string, url: string) => void
}) {
  const windowWidth = useWindowDimensions().width
  const paneDirection = terminalPaneDirection(
    paneFrame,
    controller.terminalSplitLayout,
    windowWidth
  )
  const {
    terminals,
    activeHandle,
    terminalSplitActive,
    visibleTerminalHandles,
    notifyTerminalPaneFrame
  } = controller
  const paneProps = {
    textScale: controller.terminalTextScale,
    fontStyle: controller.terminalFontStyle,
    onTextScaleChange: controller.commitPinchedTextScale,
    onRef: controller.setTerminalWebViewRef,
    onDocumentReleased: controller.releaseTerminalDocument,
    onWebReady: controller.handleTerminalWebReady,
    onCellBoxChange: controller.notifyTerminalCellBoxChange,
    onSelectionMode: controller.handleSelectionMode,
    onSelectionCopy: controller.handleSelectionCopy,
    onSelectionEvicted: controller.handleSelectionEvicted,
    onClipboardWrite: controller.handleClipboardWrite,
    onModesChanged: controller.handleModesChanged,
    onKeyboardAvoidanceMetrics: controller.handleKeyboardAvoidanceMetrics,
    onHaptic: controller.handleHaptic,
    onTerminalInput: controller.handleTerminalInput,
    onTerminalQueryReply: controller.handleTerminalQueryReply,
    onTerminalInteraction: controller.handleTerminalInteraction,
    onTerminalTap: controller.handleTerminalTap,
    onFileTap: controller.handleFileTap,
    onOpenUrl
  }
  return (
    <MountedTerminalPanes terminals={terminals} visibleHandles={visibleTerminalHandles}>
      {({ handle, title, terminalTheme }) => {
        const index = visibleTerminalHandles.indexOf(handle)
        const visible = index !== -1
        const active = handle === activeHandle
        const inSplit = terminalSplitActive && visible
        let lift = 0
        if (active || inSplit) {
          lift = terminalSplitActive
            ? computeActiveTerminalKeyboardLift({
                keyboardLift: terminalPaneKeyboardLayout(
                  paneFrame,
                  paneDirection,
                  index,
                  keyboardLift
                ).occlusion,
                metrics: controller.terminalKeyboardMetrics.get(handle),
                terminalFrameHeight:
                  controller.getTerminalPaneViewport(handle).terminalFrameRef.current?.height ?? 0
              })
            : activeTerminalKeyboardLift
        }
        return (
          <TerminalPaneView
            key={handle}
            handle={handle}
            active={active}
            visible={visible}
            splitIndex={inSplit ? index : undefined}
            splitDirection={paneDirection}
            splitFrame={paneFrame}
            keyboardInset={keyboardLift}
            title={title}
            onFrame={notifyTerminalPaneFrame}
            keyboardLift={lift}
            terminalTheme={terminalTheme}
            hostSettings={controller.terminalHostSettings}
            {...paneProps}
          />
        )
      }}
    </MountedTerminalPanes>
  )
}

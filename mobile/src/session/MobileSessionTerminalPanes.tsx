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
    commitPinchedTextScale,
    terminalFontStyle,
    activeHandle,
    terminalSplitActive,
    visibleTerminalHandles,
    notifyTerminalPaneFrame,
    handleTerminalInteraction,
    handleTerminalTap,
    setTerminalWebViewRef,
    releaseTerminalDocument,
    handleTerminalWebReady,
    notifyTerminalCellBoxChange,
    handleFileTap,
    handleTerminalInput,
    handleTerminalQueryReply,
    handleSelectionMode,
    handleSelectionCopy,
    handleSelectionEvicted,
    handleClipboardWrite,
    handleModesChanged,
    handleKeyboardAvoidanceMetrics,
    handleHaptic,
    terminalTextScale
  } = controller
  return (
    <MountedTerminalPanes terminals={terminals} visibleHandles={visibleTerminalHandles}>
      {(terminal) => (
        <TerminalPaneView
          key={terminal.handle}
          handle={terminal.handle}
          active={terminal.handle === activeHandle}
          visible={visibleTerminalHandles.includes(terminal.handle)}
          splitIndex={
            terminalSplitActive && visibleTerminalHandles.includes(terminal.handle)
              ? visibleTerminalHandles.indexOf(terminal.handle)
              : undefined
          }
          splitDirection={paneDirection}
          splitFrame={paneFrame}
          keyboardInset={keyboardLift}
          title={terminal.title}
          onFrame={notifyTerminalPaneFrame}
          keyboardLift={
            terminal.handle !== activeHandle &&
            !(terminalSplitActive && visibleTerminalHandles.includes(terminal.handle))
              ? 0
              : terminalSplitActive
                ? computeActiveTerminalKeyboardLift({
                    keyboardLift: terminalPaneKeyboardLayout(
                      paneFrame,
                      paneDirection,
                      visibleTerminalHandles.indexOf(terminal.handle),
                      keyboardLift
                    ).occlusion,
                    metrics: controller.terminalKeyboardMetrics.get(terminal.handle),
                    terminalFrameHeight:
                      controller.getTerminalPaneViewport(terminal.handle).terminalFrameRef.current
                        ?.height ?? 0
                  })
                : activeTerminalKeyboardLift
          }
          terminalTheme={terminal.terminalTheme}
          hostSettings={controller.terminalHostSettings}
          textScale={terminalTextScale}
          fontStyle={terminalFontStyle}
          onTextScaleChange={commitPinchedTextScale}
          onRef={setTerminalWebViewRef}
          onDocumentReleased={releaseTerminalDocument}
          onWebReady={handleTerminalWebReady}
          onCellBoxChange={notifyTerminalCellBoxChange}
          onSelectionMode={handleSelectionMode}
          onSelectionCopy={handleSelectionCopy}
          onSelectionEvicted={handleSelectionEvicted}
          onClipboardWrite={handleClipboardWrite}
          onModesChanged={handleModesChanged}
          onKeyboardAvoidanceMetrics={handleKeyboardAvoidanceMetrics}
          onHaptic={handleHaptic}
          onTerminalInput={handleTerminalInput}
          onTerminalQueryReply={handleTerminalQueryReply}
          onTerminalInteraction={handleTerminalInteraction}
          onTerminalTap={handleTerminalTap}
          onFileTap={handleFileTap}
          onOpenUrl={onOpenUrl}
        />
      )}
    </MountedTerminalPanes>
  )
}

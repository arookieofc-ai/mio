import { TerminalKittyKeyboardModeTracker } from '../../../../src/shared/terminal/protocol/input-modes/terminal-kitty-keyboard-mode-tracker'
import type { TerminalLaidOutCellBox } from '../viewport/terminal-cell-box'
import {
  DEFAULT_TERMINAL_FONT_STYLE,
  type TerminalFontStyle
} from '../preferences/terminal-font-style'
import { DEFAULT_TERMINAL_THEME } from '../terminal-webview-html/theme'
import { DESKTOP_TERMINAL_SCROLLBACK_ROWS_DEFAULT } from '../../../../src/shared/terminal/replay/terminal-scrollback-policy'
import { TERMINAL_DEFAULT_WORD_SEPARATOR } from '../../../../src/shared/terminal/input/terminal-word-separator'
import {
  createEngineTerminal,
  createEngineUnicode11Addon,
  createEngineWebglAddon,
  installWindowErrorReporter,
  installWindowHostTransport,
  paintWindowDocumentBackground,
  postToReactNativeWebView,
  windowCapturedEngineErrors,
  windowHasEngine,
  windowStart,
  observeWindowViewport,
  windowViewportRect,
  type TerminalDocumentHost,
  type TerminalDocumentHostSeams
} from './document-host-seams'
import type {
  TerminalDocumentDisposable,
  TerminalDocumentTerminal,
  TerminalDocumentTheme,
  TerminalDocumentWebglAddon,
  TerminalInitialOscLink
} from './document-terminal-shape'
import type { TerminalMouseGesture } from './surface-input/mouse-click-drag'
import type { TerminalTouchState } from './surface-input/surface-touch-gestures'
import type { TerminalTouchDispatch } from './surface-input/tap-dispatch'
import type { TerminalDocumentThemeMessage } from './engine/terminal-theme'

export type TerminalDocumentState = {
  [Field in keyof TerminalDocumentDefaults]: TerminalDocumentDefaults[Field]
}

export type TerminalDocumentScope = TerminalDocumentState & TerminalDocumentHostSeams

export type TerminalDocumentSelection = {
  anchor: { row: number; col: number }
  focus: { row: number; col: number }
  activeHandle: string | null
}

export type TerminalDocumentTouchOrigin = { x: number; y: number; identifier: number }

export type TerminalDocumentTapCandidate = TerminalDocumentTouchOrigin & { t: number }

export type TerminalDocumentModes = {
  bracketedPasteMode: boolean
  altScreen: boolean
  mouseTrackingMode: string
  sgrMouseMode: boolean
  sgrMousePixelsMode: boolean
  applicationCursorKeysMode: boolean
  kittyKeyboardFlags: number
  modifyOtherKeys: number
}

export type TerminalWriteQueueEntry = string | (() => void) | undefined

// Each document needs fresh state so remounts cannot inherit prior terminal state.
class TerminalDocumentDefaults {
  term: TerminalDocumentTerminal | null = null
  // Pan is measured in viewport pixels.
  panX = 0
  panY = 0
  terminalGeneration = 0
  termObserverDisposables: TerminalDocumentDisposable[] = []
  initRows = 24
  webglAddon: TerminalDocumentWebglAddon | null = null
  webglRecoveryTimer: ReturnType<typeof setTimeout> | null = null
  terminalThemeInput: TerminalDocumentThemeMessage = null
  defaultTheme: TerminalDocumentTheme = DEFAULT_TERMINAL_THEME
  terminalTheme: TerminalDocumentTheme = DEFAULT_TERMINAL_THEME
  terminalMinimumContrastRatio = 3
  // The desktop's Scrollback Rows and Word Separator settings, as the host reported them.
  scrollbackRows = DESKTOP_TERMINAL_SCROLLBACK_ROWS_DEFAULT
  wordSeparator = TERMINAL_DEFAULT_WORD_SEPARATOR
  initialOscLinks: TerminalInitialOscLink[] = []
  initialOscLinkRowOffset = 0
  lastEmittedModes: TerminalDocumentModes = {
    bracketedPasteMode: false,
    altScreen: false,
    mouseTrackingMode: 'none',
    sgrMouseMode: false,
    sgrMousePixelsMode: false,
    applicationCursorKeysMode: false,
    kittyKeyboardFlags: 0,
    modifyOtherKeys: 0
  }
  everReady = false
  // Encoding is proven by 1006/1016, RIS or live tracking enable, never guessed from replay.
  mouseEncodingKnown = false
  // Retain a chunk tail because DECSET can span writes.
  mouseModeScanTail = ''
  trackedMouseTrackingMode = 'none'
  sgrMouseMode = false
  sgrMousePixelsMode = false
  keyboardModes: TerminalKittyKeyboardModeTracker = new TerminalKittyKeyboardModeTracker()
  scrollIndicatorHideTimer: ReturnType<typeof setTimeout> | null = null
  // Last scrolled-up state sent to native (null: none yet, so a reloaded document always reports one).
  reportedScrolledUp: boolean | null = null
  handledMessageIds: number[] = []
  currentTextScale = 1
  // The family xterm draws with; a bundled font joins it only once loaded, so cells are never measured on a fallback.
  terminalFontFamily = ''
  terminalFontStyle: TerminalFontStyle = DEFAULT_TERMINAL_FONT_STYLE
  // Settles once the picked bundled face is drawn with; the first fit waits for it.
  terminalFontLoad: Promise<void> | null = null
  firstDataPending = false
  reportedCellBox: TerminalLaidOutCellBox | null = null
  activeAltScreenSnapshot = false
  currentScale = 1
  userScale = 1
  // Remember incomplete selectors across queued chunks.
  statusDotPendingSelector = false
  writeQueue: TerminalWriteQueueEntry[] = []
  writeQueueHead = 0
  writesDraining = false
  afterDrainCallbacks: (() => void)[] = []
  ready = false
  smoothScrollOffsetY = 0
  pendingNormalScrollDeltaY = 0
  normalScrollFrameId: number | null = null
  selMenu: HTMLElement | null = null
  btnCopy: HTMLElement | null = null
  btnSelAll: HTMLElement | null = null
  edgeScrollTimer: ReturnType<typeof setInterval> | null = null
  edgeScrollDir = 0
  edgeScrollClientX = 0
  edgeScrollClientY = 0
  initialOscLinkEvictionReady = false
  selectionOverlay: HTMLElement | null = null
  handleStart: HTMLElement | null = null
  handleEnd: HTMLElement | null = null
  selMode = 'navigate'
  sel: TerminalDocumentSelection | null = null
  longPressTimer: ReturnType<typeof setTimeout> | null = null
  longPressOrigin: TerminalDocumentTouchOrigin | null = null
  interactionActive = true
  tapCandidate: TerminalDocumentTapCandidate | null = null
  // Carry sub-line wheel travel between events; touch scroll resets it.
  wheelAccumDeltaY = 0
  bottomRowBackdrop = ''
  surface: HTMLElement | null = null
  pendingTerm: TerminalDocumentTerminal | null = null
  // The anchor the pending replay will restore; null after a clear or an alternate-screen snapshot.
  pendingReplayScrollAnchorRows: number | null = null
  committedTerm: TerminalDocumentTerminal | null = null
  provisionalTerm: TerminalDocumentTerminal | null = null
  committedSurface: HTMLElement | null = null
  pendingSurface: HTMLElement | null = null
  scrollIndicator: HTMLElement | null = null
  scrollThumb: HTMLElement | null = null
  terminalDataRepliesEnabled = false
  rewrappingRows = false
  nonFatalErrorNotifies = 0
  uninstallErrorReporter: (() => void) | null = null
  uninstallHostTransport: (() => void) | null = null
  cancelFontReadiness: (() => void) | null = null
  removeViewportRefit: (() => void) | null = null
  removeTapDispatch: (() => void) | null = null
  removeWebglRecovery: (() => void) | null = null
  fitRetryToken = 0
  hostFrame: { width: number; height: number } | null = null
  fitPending: string | null = null
  mouseGesture: TerminalMouseGesture | null = null
  touchDispatch: TerminalTouchDispatch = {
    mode: 'idle',
    touchId: null,
    touchIds: null,
    longPressFingerInsideOverlay: false
  }
  scheduledFrames: number[] = []
  framesStopped = false
  touchGesture: TerminalTouchState = {
    active: false,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    velY: 0,
    accumDelta: 0,
    momentumId: null,
    isPinching: false,
    pinchDist: 0,
    pinchScale: 0,
    pinchSurfX: 0,
    pinchSurfY: 0,
    startX: 0,
    startY: 0,
    startAt: 0,
    swipe: 'terminal',
    keepTouchId: null
  }
}

function createTerminalDocumentHostSeams(): TerminalDocumentHostSeams {
  return {
    postToHost: postToReactNativeWebView,
    createTerminal: createEngineTerminal,
    createUnicode11Addon: createEngineUnicode11Addon,
    createWebglAddon: createEngineWebglAddon,
    installErrorReporter: installWindowErrorReporter,
    capturedEngineErrors: windowCapturedEngineErrors,
    paintDocumentBackground: paintWindowDocumentBackground,
    installHostTransport: installWindowHostTransport,
    hasEngine: windowHasEngine,
    start: windowStart,
    viewportRect: windowViewportRect,
    observeViewport: observeWindowViewport,
    handsSwipesToPage: false,
    root: null
  }
}

export function createTerminalDocumentScope(
  host: TerminalDocumentHost = {}
): TerminalDocumentScope {
  const named = Object.fromEntries(Object.entries(host).filter(([, hook]) => hook !== undefined))
  return { ...new TerminalDocumentDefaults(), ...createTerminalDocumentHostSeams(), ...named }
}

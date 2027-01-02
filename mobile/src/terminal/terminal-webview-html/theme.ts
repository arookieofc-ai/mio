import type { RuntimeMobileTerminalTheme } from '../../../../src/shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { TOKYO_NIGHT_TERMINAL_THEME } from '../../../../src/shared/terminal-themes/tokyo-night'
import { paletteForScheme } from '../../theme/mobile-theme'

const TERMINAL_BG = paletteForScheme('dark').terminalBg

export const DEFAULT_TERMINAL_THEME: RuntimeMobileTerminalTheme['theme'] = {
  ...TOKYO_NIGHT_TERMINAL_THEME,
  background: TERMINAL_BG,
  cursorAccent: TERMINAL_BG
}

export const MOBILE_TERMINAL_CARET_OPTIONS = {
  cursorBlink: false,
  cursorStyle: 'bar',
  showCursorImmediately: true,
  cursorInactiveStyle: 'block'
} as const

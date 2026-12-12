import { terminalPaletteWithSharedBrightAccents } from './terminal-palette-shared-accents'
import type { ITheme } from '@xterm/xterm'

export const TOKYO_NIGHT_TERMINAL_THEME = {
  background: '#1a1b26',
  foreground: '#c0caf5',
  cursor: '#c0caf5',
  cursorAccent: '#1a1b26',
  selectionBackground: '#33467c',
  selectionForeground: '#c0caf5',
  ...terminalPaletteWithSharedBrightAccents({
    black: '#15161e',
    red: '#f7768e',
    green: '#9ece6a',
    yellow: '#e0af68',
    blue: '#7aa2f7',
    magenta: '#bb9af7',
    cyan: '#7dcfff',
    white: '#a9b1d6',
    brightBlack: '#414868',
    brightWhite: '#c0caf5'
  })
} satisfies ITheme

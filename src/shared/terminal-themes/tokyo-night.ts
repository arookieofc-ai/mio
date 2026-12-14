import { terminalThemeSurface } from './terminal-theme-surface'
import { terminalPaletteWithSharedBrightAccents } from './terminal-palette-shared-accents'
import type { ITheme } from '@xterm/xterm'

export const TOKYO_NIGHT_TERMINAL_THEME = {
  ...terminalThemeSurface('#1a1b26', '#c0caf5', '#33467c'),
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

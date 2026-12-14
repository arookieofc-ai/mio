import { terminalCatalogTheme } from './terminal-catalog-theme'
import type { ITheme } from '@xterm/xterm'

export const TOKYO_NIGHT_TERMINAL_THEME = terminalCatalogTheme(
  ['#1a1b26', '#c0caf5', '#33467c'],
  ['#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6'],
  { brightBlack: '#414868', brightWhite: '#c0caf5' }
) satisfies ITheme

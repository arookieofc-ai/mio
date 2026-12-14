import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'
import type { TerminalThemeMap } from './types'

export const CLASSIC_TERMINAL_THEMES: TerminalThemeMap = {
  'Tango Dark': {
    ...terminalThemeSurface('#000000', '#d3d7cf', '#555753', { selectionForeground: '#eeeeec' }),
    ...terminalAnsiPalette(
      ['#2e3436', '#cc0000', '#4e9a06', '#c4a000', '#3465a4', '#75507b', '#06989a', '#d3d7cf'],
      ['#555753', '#ef2929', '#8ae234', '#fce94f', '#729fcf', '#ad7fa8', '#34e2e2', '#eeeeec']
    )
  },

  Homebrew: {
    ...terminalThemeSurface('#000000', '#00ff00', '#005500'),
    ...terminalAnsiPalette(
      ['#000000', '#990000', '#00a600', '#999900', '#0000b2', '#b200b2', '#00a6b2', '#bfbfbf'],
      ['#666666', '#e50000', '#00d900', '#e5e500', '#0000ff', '#e500e5', '#00e5e5', '#e5e5e5']
    )
  },

  Snazzy: {
    ...terminalThemeSurface('#282a36', '#eff0eb', '#3e404a', { cursor: '#97979b' }),
    ...terminalAnsiPalette(
      ['#282a36', '#ff5c57', '#5af78e', '#f3f99d', '#57c7ff', '#ff6ac1', '#9aedfe', '#f1f1f0'],
      { brightBlack: '#686868', brightWhite: '#f1f1f0' }
    )
  }
}

import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'
import type { TerminalThemeMap } from './types'

export const DEFAULT_TERMINAL_THEMES: TerminalThemeMap = {
  // Most colors come from Ghostty. Mio raises dark selection contrast because Ghostty's
  // original #3e4451 blends into Codex-style gray instruction blocks.
  'Ghostty Default Style Dark': {
    ...terminalThemeSurface('#282c34', '#ffffff', '#5a7898'),
    ...terminalAnsiPalette(
      ['#1d1f21', '#cc6666', '#b5bd68', '#f0c674', '#81a2be', '#b294bb', '#8abeb7', '#c5c8c6'],
      ['#666666', '#d54e53', '#b9ca4a', '#e7c547', '#7aa6da', '#c397d8', '#70c0b1', '#eaeaea']
    )
  },

  'Builtin Tango Light': {
    ...terminalThemeSurface('#ffffff', '#2e3434', '#accef7'),
    // Why: Claude-style previews use ANSI accent colors for readable text,
    // so the light theme cannot keep Tango's near-white legacy values.
    ...terminalAnsiPalette(
      ['#2e3436', '#cc0000', '#4e9a06', '#8e7700', '#3465a4', '#75507b', '#05727e', '#6a6a6a'],
      ['#555753', '#ef2929', '#1b7a1b', '#6d5a00', '#204a87', '#ad7fa8', '#034b50', '#3d3d3d']
    )
  }
}

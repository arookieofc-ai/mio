import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'
import type { TerminalThemeMap } from './types'

export const POPULAR_LIGHT_TERMINAL_THEMES: TerminalThemeMap = {
  'Solarized Light': {
    ...terminalThemeSurface('#fdf6e3', '#657b83', '#eee8d5', { selectionForeground: '#586e75' }),
    ...terminalAnsiPalette(
      ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5'],
      ['#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3']
    )
  },

  'One Light': {
    ...terminalThemeSurface('#fafafa', '#383a42', '#e5e5e6', { cursor: '#526fff' }),
    ...terminalAnsiPalette(
      ['#383a42', '#e45649', '#50a14f', '#c18401', '#4078f2', '#a626a4', '#0184bc', '#a0a1a7'],
      { brightBlack: '#696c77', brightWhite: '#fafafa' }
    )
  },

  'Catppuccin Latte': {
    ...terminalThemeSurface('#eff1f5', '#4c4f69', '#acb0be', { cursor: '#dc8a78' }),
    ...terminalAnsiPalette(
      ['#5c5f77', '#d20f39', '#40a02b', '#df8e1d', '#1e66f5', '#ea76cb', '#179299', '#acb0be'],
      { brightBlack: '#6c6f85', brightWhite: '#bcc0cc' }
    )
  },

  'GitHub Light': {
    ...terminalThemeSurface('#ffffff', '#24292e', '#c8c8fa', { cursor: '#044289' }),
    ...terminalAnsiPalette(
      ['#24292e', '#d73a49', '#28a745', '#dbab09', '#0366d6', '#5a32a3', '#0598bc', '#6a737d'],
      ['#959da5', '#cb2431', '#22863a', '#b08800', '#005cc5', '#5a32a3', '#3192aa', '#d1d5da']
    )
  },

  'Rose Pine Dawn': {
    ...terminalThemeSurface('#faf4ed', '#575279', '#dfdad9', { cursor: '#9893a5' }),
    ...terminalAnsiPalette(
      ['#f2e9e1', '#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9', '#d7827e', '#575279'],
      { brightBlack: '#9893a5', brightWhite: '#575279' }
    )
  },

  'Gruvbox Light': {
    ...terminalThemeSurface('#fbf1c7', '#3c3836', '#ebdbb2'),
    ...terminalAnsiPalette(
      ['#fbf1c7', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#7c6f64'],
      ['#928374', '#9d0006', '#79740e', '#b57614', '#076678', '#8f3f71', '#427b58', '#3c3836']
    )
  },

  'Tokyo Night Light': {
    ...terminalThemeSurface('#d5d6db', '#343b58', '#9699a3'),
    ...terminalAnsiPalette(
      ['#0f0f14', '#8c4351', '#485e30', '#8f5e15', '#34548a', '#5a4a78', '#0f4b6e', '#343b58'],
      { brightBlack: '#9699a3', brightWhite: '#343b58' }
    )
  },

  'Everforest Light': {
    ...terminalThemeSurface('#fdf6e3', '#5c6a72', '#e6e2cc'),
    ...terminalAnsiPalette(
      ['#5c6a72', '#f85552', '#8da101', '#dfa000', '#3a94c5', '#df69ba', '#35a77c', '#dfd9a8'],
      { brightBlack: '#939f91', brightWhite: '#fdf6e3' }
    )
  }
}

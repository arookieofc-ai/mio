import { terminalThemeSurface } from './terminal-theme-surface'
import { terminalPaletteWithSharedBrightAccents } from './terminal-palette-shared-accents'
import type { TerminalThemeMap } from './types'

export const POPULAR_LIGHT_TERMINAL_THEMES: TerminalThemeMap = {
  'Solarized Light': {
    ...terminalThemeSurface('#fdf6e3', '#657b83', '#eee8d5', { selectionForeground: '#586e75' }),
    black: '#073642',
    red: '#dc322f',
    green: '#859900',
    yellow: '#b58900',
    blue: '#268bd2',
    magenta: '#d33682',
    cyan: '#2aa198',
    white: '#eee8d5',
    brightBlack: '#002b36',
    brightRed: '#cb4b16',
    brightGreen: '#586e75',
    brightYellow: '#657b83',
    brightBlue: '#839496',
    brightMagenta: '#6c71c4',
    brightCyan: '#93a1a1',
    brightWhite: '#fdf6e3'
  },

  'One Light': {
    ...terminalThemeSurface('#fafafa', '#383a42', '#e5e5e6', { cursor: '#526fff' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#383a42',
      red: '#e45649',
      green: '#50a14f',
      yellow: '#c18401',
      blue: '#4078f2',
      magenta: '#a626a4',
      cyan: '#0184bc',
      white: '#a0a1a7',
      brightBlack: '#696c77',
      brightWhite: '#fafafa'
    })
  },

  'Catppuccin Latte': {
    ...terminalThemeSurface('#eff1f5', '#4c4f69', '#acb0be', { cursor: '#dc8a78' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#5c5f77',
      red: '#d20f39',
      green: '#40a02b',
      yellow: '#df8e1d',
      blue: '#1e66f5',
      magenta: '#ea76cb',
      cyan: '#179299',
      white: '#acb0be',
      brightBlack: '#6c6f85',
      brightWhite: '#bcc0cc'
    })
  },

  'GitHub Light': {
    ...terminalThemeSurface('#ffffff', '#24292e', '#c8c8fa', { cursor: '#044289' }),
    black: '#24292e',
    red: '#d73a49',
    green: '#28a745',
    yellow: '#dbab09',
    blue: '#0366d6',
    magenta: '#5a32a3',
    cyan: '#0598bc',
    white: '#6a737d',
    brightBlack: '#959da5',
    brightRed: '#cb2431',
    brightGreen: '#22863a',
    brightYellow: '#b08800',
    brightBlue: '#005cc5',
    brightMagenta: '#5a32a3',
    brightCyan: '#3192aa',
    brightWhite: '#d1d5da'
  },

  'Rose Pine Dawn': {
    ...terminalThemeSurface('#faf4ed', '#575279', '#dfdad9', { cursor: '#9893a5' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#f2e9e1',
      red: '#b4637a',
      green: '#286983',
      yellow: '#ea9d34',
      blue: '#56949f',
      magenta: '#907aa9',
      cyan: '#d7827e',
      white: '#575279',
      brightBlack: '#9893a5',
      brightWhite: '#575279'
    })
  },

  'Gruvbox Light': {
    ...terminalThemeSurface('#fbf1c7', '#3c3836', '#ebdbb2'),
    black: '#fbf1c7',
    red: '#cc241d',
    green: '#98971a',
    yellow: '#d79921',
    blue: '#458588',
    magenta: '#b16286',
    cyan: '#689d6a',
    white: '#7c6f64',
    brightBlack: '#928374',
    brightRed: '#9d0006',
    brightGreen: '#79740e',
    brightYellow: '#b57614',
    brightBlue: '#076678',
    brightMagenta: '#8f3f71',
    brightCyan: '#427b58',
    brightWhite: '#3c3836'
  },

  'Tokyo Night Light': {
    ...terminalThemeSurface('#d5d6db', '#343b58', '#9699a3'),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#0f0f14',
      red: '#8c4351',
      green: '#485e30',
      yellow: '#8f5e15',
      blue: '#34548a',
      magenta: '#5a4a78',
      cyan: '#0f4b6e',
      white: '#343b58',
      brightBlack: '#9699a3',
      brightWhite: '#343b58'
    })
  },

  'Everforest Light': {
    ...terminalThemeSurface('#fdf6e3', '#5c6a72', '#e6e2cc'),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#5c6a72',
      red: '#f85552',
      green: '#8da101',
      yellow: '#dfa000',
      blue: '#3a94c5',
      magenta: '#df69ba',
      cyan: '#35a77c',
      white: '#dfd9a8',
      brightBlack: '#939f91',
      brightWhite: '#fdf6e3'
    })
  }
}

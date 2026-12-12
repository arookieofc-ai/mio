import { terminalThemeSurface } from './terminal-theme-surface'
import { terminalPaletteWithSharedBrightAccents } from './terminal-palette-shared-accents'
import type { TerminalThemeMap } from './types'
import { TOKYO_NIGHT_TERMINAL_THEME } from './tokyo-night'

export const POPULAR_DARK_CORE_TERMINAL_THEMES: TerminalThemeMap = {
  Dracula: {
    ...terminalThemeSurface('#282a36', '#f8f8f2', '#44475a'),
    black: '#21222c',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
    brightBlack: '#6272a4',
    brightRed: '#ff6e6e',
    brightGreen: '#69ff94',
    brightYellow: '#ffffa5',
    brightBlue: '#d6acff',
    brightMagenta: '#ff92df',
    brightCyan: '#a4ffff',
    brightWhite: '#ffffff'
  },
  'One Dark': {
    ...terminalThemeSurface('#282c34', '#abb2bf', '#3e4451', { cursor: '#528bff' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#282c34',
      red: '#e06c75',
      green: '#98c379',
      yellow: '#e5c07b',
      blue: '#61afef',
      magenta: '#c678dd',
      cyan: '#56b6c2',
      white: '#abb2bf',
      brightBlack: '#5c6370',
      brightWhite: '#ffffff'
    })
  },
  Nord: {
    ...terminalThemeSurface('#2e3440', '#d8dee9', '#434c5e'),
    black: '#3b4252',
    red: '#bf616a',
    green: '#a3be8c',
    yellow: '#ebcb8b',
    blue: '#81a1c1',
    magenta: '#b48ead',
    cyan: '#88c0d0',
    white: '#e5e9f0',
    brightBlack: '#4c566a',
    brightRed: '#bf616a',
    brightGreen: '#a3be8c',
    brightYellow: '#ebcb8b',
    brightBlue: '#81a1c1',
    brightMagenta: '#b48ead',
    brightCyan: '#8fbcbb',
    brightWhite: '#eceff4'
  },
  Monokai: {
    ...terminalThemeSurface('#272822', '#f8f8f2', '#49483e', { cursor: '#f8f8f0' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#272822',
      red: '#f92672',
      green: '#a6e22e',
      yellow: '#f4bf75',
      blue: '#66d9ef',
      magenta: '#ae81ff',
      cyan: '#a1efe4',
      white: '#f8f8f2',
      brightBlack: '#75715e',
      brightWhite: '#f9f8f5'
    })
  },
  'Tokyo Night': TOKYO_NIGHT_TERMINAL_THEME,
  'Gruvbox Dark': {
    ...terminalThemeSurface('#282828', '#ebdbb2', '#504945'),
    black: '#282828',
    red: '#cc241d',
    green: '#98971a',
    yellow: '#d79921',
    blue: '#458588',
    magenta: '#b16286',
    cyan: '#689d6a',
    white: '#a89984',
    brightBlack: '#928374',
    brightRed: '#fb4934',
    brightGreen: '#b8bb26',
    brightYellow: '#fabd2f',
    brightBlue: '#83a598',
    brightMagenta: '#d3869b',
    brightCyan: '#8ec07c',
    brightWhite: '#ebdbb2'
  },
  'Catppuccin Mocha': {
    ...terminalThemeSurface('#1e1e2e', '#cdd6f4', '#585b70', { cursor: '#f5e0dc' }),
    ...terminalPaletteWithSharedBrightAccents({
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#f5c2e7',
      cyan: '#94e2d5',
      white: '#bac2de',
      brightBlack: '#585b70',
      brightWhite: '#a6adc8'
    })
  },
  'Solarized Dark': {
    ...terminalThemeSurface('#002b36', '#839496', '#073642', { selectionForeground: '#93a1a1' }),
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
  }
}

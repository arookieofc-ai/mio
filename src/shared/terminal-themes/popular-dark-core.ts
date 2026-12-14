import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'
import type { TerminalThemeMap } from './types'
import { TOKYO_NIGHT_TERMINAL_THEME } from './tokyo-night'

export const POPULAR_DARK_CORE_TERMINAL_THEMES: TerminalThemeMap = {
  Dracula: {
    ...terminalThemeSurface('#282a36', '#f8f8f2', '#44475a'),
    ...terminalAnsiPalette(
      ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2'],
      ['#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff']
    )
  },
  'One Dark': {
    ...terminalThemeSurface('#282c34', '#abb2bf', '#3e4451', { cursor: '#528bff' }),
    ...terminalAnsiPalette(
      ['#282c34', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf'],
      { brightBlack: '#5c6370', brightWhite: '#ffffff' }
    )
  },
  Nord: {
    ...terminalThemeSurface('#2e3440', '#d8dee9', '#434c5e'),
    ...terminalAnsiPalette(
      ['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0'],
      ['#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4']
    )
  },
  Monokai: {
    ...terminalThemeSurface('#272822', '#f8f8f2', '#49483e', { cursor: '#f8f8f0' }),
    ...terminalAnsiPalette(
      ['#272822', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f8f8f2'],
      { brightBlack: '#75715e', brightWhite: '#f9f8f5' }
    )
  },
  'Tokyo Night': TOKYO_NIGHT_TERMINAL_THEME,
  'Gruvbox Dark': {
    ...terminalThemeSurface('#282828', '#ebdbb2', '#504945'),
    ...terminalAnsiPalette(
      ['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984'],
      ['#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2']
    )
  },
  'Catppuccin Mocha': {
    ...terminalThemeSurface('#1e1e2e', '#cdd6f4', '#585b70', { cursor: '#f5e0dc' }),
    ...terminalAnsiPalette(
      ['#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de'],
      { brightBlack: '#585b70', brightWhite: '#a6adc8' }
    )
  },
  'Solarized Dark': {
    ...terminalThemeSurface('#002b36', '#839496', '#073642', { selectionForeground: '#93a1a1' }),
    ...terminalAnsiPalette(
      ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5'],
      ['#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3']
    )
  }
}

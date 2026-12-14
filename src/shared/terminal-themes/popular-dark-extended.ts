import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'
import type { TerminalThemeMap } from './types'

export const POPULAR_DARK_EXTENDED_TERMINAL_THEMES: TerminalThemeMap = {
  'Material Dark': {
    ...terminalThemeSurface('#263238', '#eeffff', '#546e7a', { cursor: '#ffcc00' }),
    ...terminalAnsiPalette(
      ['#000000', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#eeffff'],
      { brightBlack: '#546e7a', brightWhite: '#ffffff' }
    )
  },
  'Ayu Dark': {
    ...terminalThemeSurface('#0a0e14', '#b3b1ad', '#273747', { cursor: '#e6b450' }),
    ...terminalAnsiPalette(
      ['#01060e', '#ea6c73', '#91b362', '#f9af4f', '#53bdfa', '#fae994', '#90e1c6', '#c7c7c7'],
      ['#686868', '#f07178', '#c2d94c', '#ffb454', '#59c2ff', '#ffee99', '#95e6cb', '#ffffff']
    )
  },
  Nightfox: {
    ...terminalThemeSurface('#192330', '#cdcecf', '#2b3b51'),
    ...terminalAnsiPalette(
      ['#393b44', '#c94f6d', '#81b29a', '#dbc074', '#719cd6', '#9d79d6', '#63cdcf', '#dfdfe0'],
      ['#575860', '#d16983', '#8ebaa4', '#e0c989', '#86abdc', '#baa1e2', '#7ad5d6', '#e4e4e5']
    )
  },
  Kanagawa: {
    ...terminalThemeSurface('#1f1f28', '#dcd7ba', '#2d4f67', { cursor: '#c8c093' }),
    ...terminalAnsiPalette(
      ['#090618', '#c34043', '#76946a', '#c0a36e', '#7e9cd8', '#957fb8', '#6a9589', '#c8c093'],
      ['#727169', '#e82424', '#98bb6c', '#e6c384', '#7fb4ca', '#938aa9', '#7aa89f', '#dcd7ba']
    )
  },
  'Rose Pine': {
    background: '#191724',
    foreground: '#e0def4',
    cursor: '#524f67',
    cursorAccent: '#e0def4',
    selectionBackground: '#403d52',
    selectionForeground: '#e0def4',
    ...terminalAnsiPalette(
      ['#26233a', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4'],
      { brightBlack: '#6e6a86', brightWhite: '#e0def4' }
    )
  },
  'Everforest Dark': {
    ...terminalThemeSurface('#2d353b', '#d3c6aa', '#543a48'),
    ...terminalAnsiPalette(
      ['#475258', '#e67e80', '#a7c080', '#dbbc7f', '#7fbbb3', '#d699b6', '#83c092', '#d3c6aa'],
      { brightBlack: '#697379', brightWhite: '#d3c6aa' }
    )
  },
  Palenight: {
    ...terminalThemeSurface('#292d3e', '#a6accd', '#434758', { cursor: '#ffcc00' }),
    ...terminalAnsiPalette(
      ['#292d3e', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#a6accd'],
      { brightBlack: '#676e95', brightWhite: '#ffffff' }
    )
  },
  'Horizon Dark': {
    ...terminalThemeSurface('#1c1e26', '#e0e0e0', '#2e303e', { cursor: '#e95678' }),
    ...terminalAnsiPalette(
      ['#16161c', '#e95678', '#29d398', '#fab795', '#26bbd9', '#ee64ac', '#59e1e3', '#d5d8da'],
      ['#6c6f93', '#ec6a88', '#3fdaa4', '#fbc3a7', '#3fc4de', '#f075b5', '#6be4e6', '#f0f0f0']
    )
  },
  'Night Owl': {
    ...terminalThemeSurface('#011627', '#d6deeb', '#1d3b53', { cursor: '#80a4c2' }),
    ...terminalAnsiPalette(
      ['#011627', '#ef5350', '#22da6e', '#addb67', '#82aaff', '#c792ea', '#21c7a8', '#ffffff'],
      ['#575656', '#ef5350', '#22da6e', '#ffeb95', '#82aaff', '#c792ea', '#7fdbca', '#ffffff']
    )
  },
  Slatewave: {
    ...terminalThemeSurface('#282c34', '#e2e8f0', '#334155', { cursor: '#5eead4' }),
    ...terminalAnsiPalette(
      ['#1e293b', '#fb7185', '#5eead4', '#f59e0b', '#38bdf8', '#b388ff', '#0e7490', '#e2e8f0'],
      ['#475569', '#ef5350', '#99f6e4', '#fcd34d', '#7dd3fc', '#c4b5fd', '#67e8f9', '#f1f5f9']
    )
  }
}

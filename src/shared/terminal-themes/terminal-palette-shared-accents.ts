import type { ITheme } from '@xterm/xterm'

type SharedBrightAccentPalette = Pick<
  Required<ITheme>,
  | 'black'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'brightBlack'
  | 'brightWhite'
>

export function terminalPaletteWithSharedBrightAccents({
  brightWhite,
  ...colors
}: SharedBrightAccentPalette) {
  return {
    ...colors,
    brightRed: colors.red,
    brightGreen: colors.green,
    brightYellow: colors.yellow,
    brightBlue: colors.blue,
    brightMagenta: colors.magenta,
    brightCyan: colors.cyan,
    brightWhite
  }
}

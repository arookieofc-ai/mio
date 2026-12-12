import { terminalPaletteWithSharedBrightAccents } from './terminal-palette-shared-accents'

// ANSI indices 0–7 and 8–15 use the same color order.
type AnsiRow = readonly [
  black: string,
  red: string,
  green: string,
  yellow: string,
  blue: string,
  magenta: string,
  cyan: string,
  white: string
]

export function terminalAnsiPalette(
  [black, red, green, yellow, blue, magenta, cyan, white]: AnsiRow,
  bright: AnsiRow | { brightBlack: string; brightWhite: string }
) {
  const normal = { black, red, green, yellow, blue, magenta, cyan, white }
  if ('brightBlack' in bright) {
    return terminalPaletteWithSharedBrightAccents({ ...normal, ...bright })
  }
  const [
    brightBlack,
    brightRed,
    brightGreen,
    brightYellow,
    brightBlue,
    brightMagenta,
    brightCyan,
    brightWhite
  ] = bright
  return {
    ...normal,
    brightBlack,
    brightRed,
    brightGreen,
    brightYellow,
    brightBlue,
    brightMagenta,
    brightCyan,
    brightWhite
  }
}

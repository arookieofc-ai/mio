import { terminalAnsiPalette } from './terminal-ansi-palette'
import { terminalThemeSurface } from './terminal-theme-surface'

type TerminalAnsiColors = Parameters<typeof terminalAnsiPalette>

export function terminalCatalogTheme(
  surface: Parameters<typeof terminalThemeSurface>,
  normal: TerminalAnsiColors[0],
  bright: TerminalAnsiColors[1]
) {
  return { ...terminalThemeSurface(...surface), ...terminalAnsiPalette(normal, bright) }
}

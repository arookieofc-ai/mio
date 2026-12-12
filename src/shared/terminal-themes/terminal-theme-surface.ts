export function terminalThemeSurface(
  background: string,
  foreground: string,
  selectionBackground: string,
  {
    cursor = foreground,
    selectionForeground = foreground
  }: {
    cursor?: string
    selectionForeground?: string
  } = {}
) {
  return {
    background,
    foreground,
    cursor,
    cursorAccent: background,
    selectionBackground,
    selectionForeground
  }
}

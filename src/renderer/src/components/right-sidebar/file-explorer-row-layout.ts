import type { AppState } from '@/store/types'

export const FILE_EXPLORER_ROW_HEIGHT = 22
export const FILE_EXPLORER_INDENT = 12
export const FILE_EXPLORER_LEFT_PADDING = 8

export const CLASSIC_ROW = {
  height: FILE_EXPLORER_ROW_HEIGHT,
  indent: FILE_EXPLORER_INDENT,
  inset: FILE_EXPLORER_LEFT_PADDING,
  classic: true
}
const ROW_LAYOUTS = {
  classic: CLASSIC_ROW,
  islands: { height: 24, indent: 18, inset: 12, classic: false },
  compact: { height: 22, indent: 18, inset: 8, classic: false }
}

export type FileExplorerRowLayout = typeof CLASSIC_ROW

export function selectFileExplorerRowLayout(
  state: Pick<AppState, 'settings'>
): FileExplorerRowLayout {
  return ROW_LAYOUTS[state.settings?.workbenchLayout === 'compact' ? 'compact' : 'islands']
}

export function getFileExplorerRowPadding(
  depth: number,
  layout = CLASSIC_ROW,
  extra = 0
): number | string {
  const padding = Math.max(0, depth) * layout.indent + layout.inset + extra
  return layout.classic ? padding : `min(${padding}px, 100% - 8rem)`
}

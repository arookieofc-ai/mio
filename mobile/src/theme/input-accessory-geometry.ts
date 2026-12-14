import { StyleSheet } from 'react-native'
import { typography, type MobilePalette } from './mobile-theme'

const rowHeight = 46
const keyHeight = 32
const keyAlignment = { alignItems: 'center', justifyContent: 'center' } as const

export const accessoryGeometry = {
  rowHeight,
  keyHeight,
  inset: (rowHeight - keyHeight) / 2,
  key: { height: keyHeight, minWidth: 34, paddingHorizontal: 9 } as const,
  // One key holds all four arrows, so they fit beside the other controls.
  arrow: { width: 28, height: keyHeight, ...keyAlignment }
}

export function accessoryRowStyle<Insets extends { paddingHorizontal: number }>(
  colors: MobilePalette,
  insets: Insets
) {
  return {
    height: rowHeight,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    ...insets,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  }
}

export function accessoryKeyLabel(colors: MobilePalette) {
  return {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '500' as const,
    fontFamily: typography.monoFamily
  }
}

import type { TextStyle, ViewStyle } from 'react-native'
import { spacing } from '../../theme/mobile-theme'

export function navBarTitleRow(gap: number = spacing.xs) {
  return { flexDirection: 'row', alignItems: 'center', gap, maxWidth: '100%' } satisfies ViewStyle
}

export function navBarSubtitleRow() {
  return { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 } satisfies ViewStyle
}

export function navBarTitleText(color: string) {
  return { color, fontSize: 16, fontWeight: '600' } satisfies TextStyle
}

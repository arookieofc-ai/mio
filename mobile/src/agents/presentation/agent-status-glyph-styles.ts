import { radii, type MobilePalette } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'

export function agentStatusGlyphStyles(
  slotSize: number,
  dotSize: number,
  spinnerStroke: number,
  unconfirmedColor = (colors: MobilePalette) => colors.statusAmber
) {
  const dotStyle = () => ({ width: dotSize, height: dotSize, borderRadius: radii.pill })
  return themedStyleSheet((colors) => ({
    wrapper: { width: slotSize, height: slotSize, alignItems: 'center', justifyContent: 'center' },
    dot: dotStyle(),
    dashedRing: {
      width: 8,
      height: 8,
      borderRadius: radii.pill,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: unconfirmedColor(colors)
    },
    spinner: { ...dotStyle(), borderWidth: spinnerStroke }
  }))
}

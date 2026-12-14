import { StyleSheet } from 'react-native'
import { feedback, radii, spacing, typography } from '../../../theme/mobile-theme'
import {
  accessoryGeometry,
  accessoryKeyLabel,
  accessoryRowStyle
} from '../../../theme/input-accessory-geometry'
import { themedStyleSheet } from '../../../theme/themed-styles'

const KEY_GAP = spacing.sm
const KEY_RADIUS = radii.control
// The smart group wraps its keys with this much room on each side, inside the same row.
const SMART_GROUP_INSET = spacing.xs

/** An arrow segment's touch box: the row's height, and halfway into the gap on the cluster's ends. */
export const TERMINAL_ARROW_HIT_SLOP = {
  top: accessoryGeometry.inset,
  bottom: accessoryGeometry.inset
} as const

/** Grows each 32 pt key to the row's height and halfway into its neighbours' gaps. */
export const TERMINAL_KEY_HIT_SLOP = {
  ...TERMINAL_ARROW_HIT_SLOP,
  left: KEY_GAP / 2,
  right: KEY_GAP / 2
} as const

const key = {
  ...accessoryGeometry.key,
  borderRadius: KEY_RADIUS,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5
} as const

export const terminalDockStylesSheet = themedStyleSheet((colors) => ({
  dock: {
    zIndex: 20,
    backgroundColor: colors.bgPanel
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  liveField: {
    flex: 1,
    minWidth: 0
  },
  keyRow: accessoryRowStyle(colors, { gap: KEY_GAP, paddingHorizontal: spacing.sm }),
  keyScroll: {
    flex: 1,
    minWidth: 0
  },
  keyScrollContent: {
    alignItems: 'center',
    gap: KEY_GAP,
    paddingVertical: accessoryGeometry.inset
  },
  key: {
    ...key,
    backgroundColor: colors.bgRaised
  },
  arrowCluster: {
    height: accessoryGeometry.keyHeight,
    flexDirection: 'row',
    borderRadius: KEY_RADIUS,
    backgroundColor: colors.bgRaised,
    overflow: 'hidden'
  },
  arrowKey: { ...accessoryGeometry.arrow },
  arrowKeyDivided: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.translucentFill
  },
  arrowKeyPressed: {
    backgroundColor: colors.translucentFill
  },
  // The user's own keys from Settings, told apart from the built-in ones.
  customKey: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.composerBorder
  },
  keyText: accessoryKeyLabel(colors),
  keyPressed: { opacity: feedback.pressedOpacity },
  // A Shift, Ctrl or Alt latch armed for the next key, and one locked on (the Duo rail's look).
  // A border on every latch, so arming one doesn't widen it.
  keyLatch: {
    borderWidth: 1,
    borderColor: 'transparent'
  },
  keyLatched: {
    borderColor: colors.textPrimary
  },
  keyLocked: {
    backgroundColor: colors.textPrimary
  },
  keyTextLocked: {
    color: colors.bgBase
  },
  smartGroup: {
    height: accessoryGeometry.keyHeight + SMART_GROUP_INSET * 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SMART_GROUP_INSET,
    paddingLeft: spacing.sm,
    paddingRight: SMART_GROUP_INSET,
    borderRadius: KEY_RADIUS + SMART_GROUP_INSET,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.composerBorder,
    backgroundColor: colors.composerSurface
  },
  smartDivider: {
    width: StyleSheet.hairlineWidth,
    height: accessoryGeometry.keyHeight - spacing.sm,
    backgroundColor: colors.translucentFill
  },
  smartKeyStack: {
    alignItems: 'center'
  },
  smartKeyWord: {
    color: colors.textPrimary,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  smartKeyCombo: {
    color: colors.textSecondary,
    fontSize: 10,
    fontFamily: typography.monoFamily
  },
  // The prompt's accept key, in the app's filled primary.
  smartKeyPrimary: {
    backgroundColor: colors.surfaceBright
  },
  smartKeyPrimaryText: {
    color: colors.bgBase
  },
  ghostKey: {
    ...key,
    backgroundColor: 'transparent'
  },
  ghostKeyText: {
    color: colors.textSecondary
  },
  disabled: {
    opacity: feedback.disabledOpacity
  },
  sheetContent: {
    paddingBottom: spacing.lg
  },
  sheetKey: {
    backgroundColor: colors.sheetGroup
  },
  sheetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: KEY_GAP
  }
}))

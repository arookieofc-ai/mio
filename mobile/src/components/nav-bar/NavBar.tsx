import { useCallback, useMemo, useRef, type ReactNode } from 'react'
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle
} from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { useReducedMotionEnabled } from '../../platform/accessibility/use-reduced-motion'
import { pressedStyle, spacing } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { useWorkingSweep } from '../motion/use-working-motion'
import { NAV_BAR_BUTTON_SIZE } from './NavBarButton'
import { navBarSubtitleRow, navBarTitleRow, navBarTitleText } from './nav-bar-label-styles'

export const NAV_BAR_HEIGHT = 52

export type NavBarScrollProps = {
  ref: (node: unknown) => void
  onScroll: ReturnType<typeof Animated.event>
  scrollEventThrottle: number
}

/** Scroll-only bottom hairline state shared by a sticky header and its scrollable list. */
export function useNavBarScrollDivider() {
  const scrollY = useRef(new Animated.Value(0)).current
  const reset = useCallback(() => {
    scrollY.setValue(0)
  }, [scrollY])
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: Platform.OS !== 'web'
      }),
    [scrollY]
  )
  const dividerOpacity = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [0, 12],
        outputRange: [0, 1],
        extrapolate: 'clamp'
      }),
    [scrollY]
  )
  const ref = useCallback(
    (node: unknown) => {
      if (!node) {
        scrollY.setValue(0)
      }
    },
    [scrollY]
  )
  return useMemo(
    () => ({
      dividerOpacity,
      reset,
      scrollProps: { ref, onScroll, scrollEventThrottle: 16 } satisfies NavBarScrollProps
    }),
    [dividerOpacity, onScroll, ref, reset]
  )
}

type NavBarProps = {
  grouped?: boolean
  /** Usually the back button; a side-panel or close button where a screen has no back. */
  leading?: ReactNode
  title?: string
  /** Before the title, as a chat's avatar is. */
  titleLeading?: ReactNode
  /** One short line under the title: host, workspace, or a status. */
  subtitle?: ReactNode
  /** Replaces the title block, e.g. the session title that opens its details card. */
  center?: ReactNode
  /** At most two NavBarButtons; anything more belongs in the ⋯ menu. */
  trailing?: ReactNode
  /** A switcher or filter row under the title; it shares the bar's band, so the list slides under both. */
  accessory?: ReactNode
  style?: StyleProp<ViewStyle>
  /** From useCollapsingTitle: the title waits until the list's PageTitle has scrolled under the bar. */
  titleOpacity?: Animated.AnimatedInterpolation<number>
  dividerOpacity?: Animated.AnimatedInterpolation<number>
  /** From useRefreshHint: shown data is refreshing in the background. */
  refreshing?: boolean
}

// The one top bar: leading button, a centred compact title, and up to two trailing buttons.
export function NavBar({
  leading,
  grouped = false,
  title,
  titleLeading,
  subtitle,
  center,
  trailing,
  accessory,
  style,
  titleOpacity,
  dividerOpacity,
  refreshing = false
}: NavBarProps) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View
      style={[
        styles.chrome,
        grouped && styles.chromeGrouped,
        dividerOpacity && styles.chromeWithoutDivider,
        style
      ]}
    >
      <View style={styles.bar}>
        <View style={styles.side}>{leading}</View>
        <Animated.View style={[styles.center, titleOpacity && { opacity: titleOpacity }]}>
          {center ?? (
            <>
              {title !== undefined && titleLeading ? (
                <View style={styles.titleRow}>
                  {titleLeading}
                  <Text
                    style={[styles.title, styles.titleButtonText]}
                    numberOfLines={1}
                    accessibilityRole="header"
                  >
                    {title}
                  </Text>
                </View>
              ) : title !== undefined ? (
                <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
                  {title}
                </Text>
              ) : null}
              {subtitle !== undefined ? (
                typeof subtitle === 'string' ? (
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : (
                  <View style={styles.subtitleRow}>{subtitle}</View>
                )
              ) : null}
            </>
          )}
        </Animated.View>
        <View style={[styles.side, styles.trailing]}>{trailing}</View>
      </View>
      {accessory !== undefined && accessory !== null ? (
        <View style={styles.accessory}>{accessory}</View>
      ) : null}
      {dividerOpacity ? (
        <Animated.View pointerEvents="none" style={[styles.divider, { opacity: dividerOpacity }]} />
      ) : null}
      {refreshing ? <NavBarRefreshLine /> : null}
    </View>
  )
}

// Sits on its parent's bottom edge so the title, subtitle and accessory never move.
export function NavBarRefreshLine() {
  const styles = useThemedStyles(stylesSheet)
  const reducedMotion = useReducedMotionEnabled()
  const sweep = useWorkingSweep(reducedMotion === false)
  // Draw nothing until the preference is known, so a reveal never swaps shapes.
  if (reducedMotion === null) {
    return null
  }
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.refreshTrack}
    >
      <Animated.View
        ref={sweep.ref}
        onLayout={sweep.onLayout}
        style={[styles.refreshSegment, reducedMotion ? styles.refreshSegmentStill : sweep.style]}
      />
    </View>
  )
}

/** A title that opens a picker, e.g. the diff screen's file name that opens Jump to file. */
export function NavBarTitleButton({
  title,
  subtitle,
  onPress,
  accessibilityLabel
}: {
  title: string
  subtitle?: string
  onPress: () => void
  accessibilityLabel: string
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.titleButton, pressed && pressedStyle]}
    >
      <View style={styles.titleButtonRow}>
        <Text style={[styles.title, styles.titleButtonText]} numberOfLines={1}>
          {title}
        </Text>
        <ChevronDown size={14} color={colors.textSecondary} strokeWidth={2.2} />
      </View>
      {subtitle !== undefined ? (
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  )
}

/** Subtitle text for a custom subtitle row, e.g. beside a connection dot. */
export function NavBarSubtitleText({ children }: { children: ReactNode }) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <Text style={styles.subtitle} numberOfLines={1}>
      {children}
    </Text>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  chromeGrouped: { backgroundColor: colors.groupedPage },
  chrome: {
    backgroundColor: colors.bgBase,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle
  },
  bar: {
    height: NAV_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md
  },
  accessory: {
    paddingBottom: spacing.sm
  },
  chromeWithoutDivider: {
    borderBottomColor: 'transparent'
  },
  divider: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -StyleSheet.hairlineWidth,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle
  },
  refreshTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -StyleSheet.hairlineWidth,
    height: 2,
    overflow: 'hidden'
  },
  refreshSegment: {
    width: '28%',
    height: '100%',
    borderRadius: 1,
    backgroundColor: colors.textSecondary
  },
  refreshSegmentStill: {
    width: '100%',
    opacity: 0.45
  },
  // Equal sides keep the title centred whatever the buttons on either side; the floor fits two
  // buttons, so a long title truncates instead of covering them.
  side: {
    flex: 1,
    flexBasis: 0,
    minWidth: NAV_BAR_BUTTON_SIZE * 2 + spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  trailing: {
    justifyContent: 'flex-end'
  },
  center: {
    flexShrink: 1,
    maxWidth: '62%',
    alignItems: 'center'
  },
  title: navBarTitleText(colors.textPrimary),
  titleRow: navBarTitleRow(),
  subtitleRow: navBarSubtitleRow(),
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    flexShrink: 1
  },
  titleButton: {
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
    maxWidth: '100%'
  },
  titleButtonRow: navBarTitleRow(),
  titleButtonText: {
    flexShrink: 1
  }
}))

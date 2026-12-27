import { useMemo, useSyncExternalStore } from 'react'
import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import { Slot, usePathname } from 'expo-router'
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { ZERO_SAFE_AREA_INSETS } from '../src/mobile-web-shell/bridge/page-geometry/bridge-safe-area-insets'
import { DetailCardHostProvider } from '../src/components/detail-cards/detail-card-host'
import { SideSafeArea } from '../src/layout/side-safe-area'
import { usePageBridgeClientIfPresent } from '../src/transport/connection/client-context.web'
import { themedStyleSheet, useThemedStyles } from '../src/theme/themed-styles'
import { isOverlayPageRoute } from '../src/new-workspace/overlay-page-route'
import { radii, spacing, type } from '../src/theme/mobile-theme'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'

// Provide shell insets below ExpoRoot (WebView CSS env insets are zero); pad only sides to avoid DefaultNavigator’s duplicate all-edge SafeAreaView.
export default function PageRootLayout() {
  const client = usePageBridgeClientIfPresent()
  if (!client) {
    return <StandaloneWebNotice />
  }
  return <PageRootWithBridge client={client} />
}

function PageRootWithBridge({
  client
}: {
  client: NonNullable<ReturnType<typeof usePageBridgeClientIfPresent>>
}) {
  const styles = useThemedStyles(stylesSheet)
  const insets = useSyncExternalStore(
    client.onSafeAreaInsetsUpdate,
    () => client.getShellSession()?.safeAreaInsets ?? ZERO_SAFE_AREA_INSETS
  )
  const { width, height } = useWindowDimensions()
  const transparent = isOverlayPageRoute(usePathname())
  const frame = useMemo(() => ({ x: 0, y: 0, width, height }), [width, height])
  return (
    <SafeAreaFrameContext.Provider value={frame}>
      <SafeAreaInsetsContext.Provider value={insets}>
        <View style={[styles.root, transparent && styles.transparent]}>
          <DetailCardHostProvider>
            <SideSafeArea>
              <Slot />
            </SideSafeArea>
          </DetailCardHostProvider>
        </View>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  )
}

function StandaloneWebNotice() {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  return (
    <View style={styles.fallback}>
      <Text style={styles.fallbackTitle}>
        {t('app.mobileWebShell.openFromShell', 'Open Mio from the mobile web shell')}
      </Text>
      <Text style={styles.fallbackBody}>
        {t(
          'app.mobileWebShell.needsDesktopShell',
          'This preview needs the desktop shell to provide a paired connection. Start the app from Mio on your computer, then retry this page.'
        )}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => window.location.reload()}
        style={styles.fallbackButton}
      >
        <Text style={styles.fallbackButtonLabel}>{t('common.retry', 'Retry')}</Text>
      </Pressable>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  transparent: {
    backgroundColor: 'transparent'
  },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.bgBase
  },
  fallbackTitle: {
    ...type.detailTitle,
    color: colors.textPrimary,
    textAlign: 'center'
  },
  fallbackBody: {
    maxWidth: 420,
    marginTop: spacing.md,
    ...type.body,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  fallbackButton: {
    marginTop: spacing.lg,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    justifyContent: 'center',
    borderRadius: radii.control,
    backgroundColor: colors.accentBlue
  },
  fallbackButtonLabel: {
    ...type.button,
    color: colors.onAccent
  }
}))

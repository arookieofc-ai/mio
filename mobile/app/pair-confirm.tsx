import { useCallback, useState } from 'react'
import { View, BackHandler, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { ChevronLeft, CircleAlert, Laptop } from 'lucide-react-native'
import { pairConfirmServerName } from '../src/pairing/pair-confirm-server-name'
import {
  resolvePairConfirmRouteState,
  type PairConfirmRouteState
} from '../src/pairing/pair-confirm-state'
import { useMobilePairingAttempt } from '../src/pairing/use-mobile-pairing-attempt'
import { spacing, typography } from '../src/theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../src/theme/themed-styles'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'
import { formatConnectionLogHistory } from '../src/diagnostics/connection-diagnostics-report'
import { MobileStateView } from '../src/components/feedback/MobileStateView'
import { NavBar } from '../src/components/nav-bar/NavBar'
import { NavBarButton } from '../src/components/nav-bar/NavBarButton'
import { SheetPrimaryButton } from '../src/components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../src/components/sheets/SheetSecondaryButton'
import { PairingProgress } from '../src/pairing/pairing-visuals'

type Status = 'awaiting-confirm' | 'connecting' | 'error'

export default function PairConfirmScreen() {
  const t = useMobileTranslation()
  const params = useLocalSearchParams<{ code?: string | string[] }>()
  const code = typeof params.code === 'string' ? params.code : undefined
  return (
    <PairConfirmContent
      key={code}
      // Named only when this phone's own page asked that server for the pairing.
      serverName={pairConfirmServerName(code)}
      routeState={resolvePairConfirmRouteState(params.code, t)}
    />
  )
}

function PairConfirmContent({
  routeState,
  serverName
}: {
  routeState: PairConfirmRouteState
  serverName: string | null
}) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [status, setStatus] = useState<Status>('awaiting-confirm')
  const [errorMessage, setErrorMessage] = useState('')
  const {
    start,
    cancel: cancelPairing,
    setRootRef,
    logs,
    paired
  } = useMobilePairingAttempt({
    screen: 'confirm',
    router,
    t,
    setStatus,
    setErrorMessage
  })

  const offer = routeState.offer
  const resolvedStatus =
    status === 'awaiting-confirm' && routeState.kind === 'error' ? 'error' : status
  const resolvedErrorMessage =
    status === 'awaiting-confirm' && routeState.kind === 'error'
      ? routeState.errorMessage
      : errorMessage

  const cancel = useCallback(() => {
    cancelPairing()
    router.replace('/')
  }, [cancelPairing, router])

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        cancel()
        return true
      })
      return () => subscription.remove()
    }, [cancel])
  )

  let body
  if (offer && resolvedStatus === 'awaiting-confirm') {
    body = (
      <>
        <MobileStateView
          icon={Laptop}
          title={
            serverName
              ? t('app.pairConfirm.pairNamedServer', 'Pair with {{server}}?', {
                  server: serverName
                })
              : t('app.pairConfirm.pairThisComputer', 'Pair with this computer?')
          }
          message={t('app.pairConfirm.onlyYourOwn', 'Only pair with a computer you trust.')}
        />
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <SheetPrimaryButton
            label={t('app.pairConfirm.pairButton', 'Pair')}
            onPress={() => void start(offer)}
          />
          <SheetSecondaryButton label={t('common.cancel', 'Cancel')} onPress={cancel} />
        </View>
      </>
    )
  } else if (resolvedStatus === 'connecting') {
    body = (
      <View style={[styles.centered, { paddingBottom: insets.bottom }]}>
        <PairingProgress
          succeeded={paired}
          connectingLabel={t('app.pairConfirm.connecting', 'Connecting…')}
          labelStyle={styles.connectingText}
        />
      </View>
    )
  } else {
    // Scrolls so an opened log never pushes Back to home off screen.
    body = (
      <ScrollView contentContainerStyle={styles.scrollFill}>
        <MobileStateView
          icon={CircleAlert}
          title={t('app.pairScan.couldNotPair', 'Couldn’t pair')}
          message={resolvedErrorMessage}
          details={logs.length > 0 ? formatConnectionLogHistory(logs) : null}
          action={{ label: t('app.pairConfirm.backToHome', 'Back to home'), onPress: cancel }}
          bottomInset={insets.bottom}
        />
      </ScrollView>
    )
  }

  return (
    <View ref={setRootRef} style={[styles.container, { paddingTop: insets.top }]}>
      <NavBar
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('common.back', 'Back')}
            onPress={cancel}
          />
        }
      />
      {body}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  scrollFill: { flexGrow: 1 },
  foot: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  connectingText: {
    color: colors.textSecondary,
    fontSize: typography.bodySize,
    marginTop: spacing.lg
  }
}))

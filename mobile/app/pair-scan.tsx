import * as reticle from '../src/pairing/pairing-scan-reticle-dimensions'
import { useState, useRef, useCallback, useEffect } from 'react'
import {
  AppState,
  View,
  Text,
  Pressable,
  Linking,
  ScrollView,
  StyleSheet,
  type LayoutChangeEvent
} from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import {
  CameraOff,
  ChevronLeft,
  CircleAlert,
  Clipboard as ClipboardIcon
} from 'lucide-react-native'
import { decodePairingUrl, parsePairingCode } from '../src/pairing/pairing'
import { getPairingScanErrorMessage } from '../src/pairing/pairing-scan-error-message'
import { takePastedPairingCode } from '../src/pairing/pasted-pairing-code'
import { useMobilePairingAttempt } from '../src/pairing/use-mobile-pairing-attempt'
import { formatConnectionLogHistory } from '../src/diagnostics/connection-diagnostics-report'
import { spacing, pressedStyle } from '../src/theme/mobile-theme'
import { useThemedStyles } from '../src/theme/themed-styles'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'
import { TextInputModal } from '../src/components/sheets/TextInputModal'
import { NavBar } from '../src/components/nav-bar/NavBar'
import { NavBarButton } from '../src/components/nav-bar/NavBarButton'
import { MobileStateView } from '../src/components/feedback/MobileStateView'
import { CAMERA_INK, pairScanStylesSheet } from '../src/pair-scan-styles'
import {
  PairingProgress,
  SCAN_DECODE_BEAT_MS,
  ScanReticle,
  waitForBeat
} from '../src/pairing/pairing-visuals'

export default function PairScanScreen() {
  const styles = useThemedStyles(pairScanStylesSheet)
  const t = useMobileTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  // Feed's Paste code hands its code over in memory; it pairs without the camera.
  const [pastedCode] = useState(takePastedPairingCode)
  const [permission, requestPermission, getPermission] = useCameraPermissions()
  const [status, setStatus] = useState<'scanning' | 'connecting' | 'error'>(() =>
    pastedCode ? 'connecting' : 'scanning'
  )
  const [decoded, setDecoded] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [pasteVisible, setPasteVisible] = useState(false)
  const [cameraAsked, setCameraAsked] = useState(false)
  const [cameraPermissionError, setCameraPermissionError] = useState<string | null>(null)
  // Which way the last code came in, so a failure offers that way again first.
  const [lastCodePasted, setLastCodePasted] = useState(pastedCode !== null)
  const [cameraBounds, setCameraBounds] = useState({ width: 0, height: 0 })
  const processingRef = useRef(false)
  const onPairingFailure = useCallback(() => {
    processingRef.current = false
  }, [])
  const { start, setRootRef, resetLogs, logs, paired } = useMobilePairingAttempt({
    screen: 'scan',
    router,
    t,
    setStatus,
    setErrorMessage,
    onFailure: onPairingFailure
  })

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void getPermission().catch(() => {
          setCameraPermissionError(
            t(
              'app.pairScan.cameraPermissionCheckFailed',
              'Could not check camera access. Try again or paste the pairing code.'
            )
          )
        })
      }
    })
    return () => subscription.remove()
  }, [getPermission, t])

  const requestCameraPermission = useCallback(async () => {
    setCameraPermissionError(null)
    try {
      return await requestPermission()
    } catch {
      setCameraPermissionError(
        t(
          'app.pairScan.cameraPermissionRequestFailed',
          'Could not access the camera. Try again or paste the pairing code.'
        )
      )
      return null
    }
  }, [requestPermission, t])

  const openCameraSettings = useCallback(async () => {
    setCameraPermissionError(null)
    try {
      await Linking.openSettings()
    } catch {
      setCameraPermissionError(
        t(
          'app.pairScan.settingsOpenFailed',
          'Could not open Settings. Open it manually and allow camera access.'
        )
      )
    }
  }, [t])

  const handleBarCodeScanned = useCallback(
    ({ data }: { data: string }) => {
      if (processingRef.current) {
        return
      }
      processingRef.current = true
      setLastCodePasted(false)

      const offer = decodePairingUrl(data)
      if (!offer) {
        setStatus('error')
        setErrorMessage(getPairingScanErrorMessage(data, t))
        processingRef.current = false
        return
      }

      setDecoded(true)
      void waitForBeat(SCAN_DECODE_BEAT_MS).then(() => start(offer))
    },
    [start, t]
  )

  const handlePasteSubmit = useCallback(
    (input: string) => {
      setPasteVisible(false)
      if (processingRef.current) {
        return
      }
      processingRef.current = true
      setLastCodePasted(true)
      // A new code’s failure must not show the last attempt’s log.
      resetLogs()

      const offer = parsePairingCode(input)
      if (!offer) {
        setStatus('error')
        setErrorMessage(
          t(
            'app.pairScan.invalidPairingCode',
            'Not a valid pairing code — copy it from your computer and paste again'
          )
        )
        processingRef.current = false
        return
      }

      void start(offer)
    },
    [resetLogs, start, t]
  )

  const pastedCodeHandledRef = useRef(false)
  useEffect(() => {
    if (pastedCode && !pastedCodeHandledRef.current) {
      pastedCodeHandledRef.current = true
      handlePasteSubmit(pastedCode)
    }
  }, [handlePasteSubmit, pastedCode])

  // Scan code already asked for the camera: the system prompt opens with the screen, no Continue page.
  const cameraUndecided = permission !== null && !permission.granted && permission.canAskAgain
  useEffect(() => {
    if (
      cameraUndecided &&
      !cameraAsked &&
      status === 'scanning' &&
      !pasteVisible &&
      !processingRef.current
    ) {
      void requestCameraPermission().finally(() => setCameraAsked(true))
    }
  }, [cameraAsked, cameraUndecided, pasteVisible, requestCameraPermission, status])

  const handleCameraLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    const nextBounds = {
      width: Math.round(width),
      height: Math.round(height)
    }
    setCameraBounds((currentBounds) =>
      currentBounds.width === nextBounds.width && currentBounds.height === nextBounds.height
        ? currentBounds
        : nextBounds
    )
  }, [])

  function retry() {
    setStatus('scanning')
    setDecoded(false)
    setErrorMessage('')
    setCameraPermissionError(null)
    resetLogs()
    processingRef.current = false
  }

  // The sheet opens over whatever is showing; only submitting a code moves on.
  const pasteAction = {
    label: t('app.pairScan.pasteCode', 'Paste code'),
    onPress: () => setPasteVisible(true)
  }
  const scanAction = { label: t('app.pairScan.scanCode', 'Scan code'), onPress: retry }
  const canAskCamera = permission?.canAskAgain ?? true
  // Keep QR guide square even on rectangular iPad previews.
  const reticleSize = Math.min(
    Math.round(Math.min(cameraBounds.width, cameraBounds.height) * reticle.SCALE),
    reticle.MAX_SIZE
  )

  let body
  if (status === 'connecting') {
    body = (
      <View style={[styles.centered, { paddingBottom: insets.bottom }]}>
        <PairingProgress
          succeeded={paired}
          connectingLabel={t('app.pairScan.connecting', 'Connecting…')}
          labelStyle={styles.connectingText}
        />
      </View>
    )
  } else if (status === 'error') {
    // Scrolls so an opened log never pushes the actions off screen.
    body = (
      <ScrollView contentContainerStyle={styles.scrollFill}>
        <MobileStateView
          icon={CircleAlert}
          title={t('app.pairScan.couldNotPair', 'Couldn’t pair')}
          message={errorMessage}
          details={logs.length > 0 ? formatConnectionLogHistory(logs) : null}
          secondaryAction={lastCodePasted ? scanAction : pasteAction}
          action={
            lastCodePasted
              ? pasteAction
              : { label: t('app.pairScan.retry', 'Try again'), onPress: retry }
          }
          bottomInset={insets.bottom}
        />
      </ScrollView>
    )
  } else if (
    cameraPermissionError ||
    (permission && !permission.granted && (!permission.canAskAgain || cameraAsked))
  ) {
    body = (
      <MobileStateView
        icon={CameraOff}
        title={t('app.pairScan.cameraOff', 'Camera is off')}
        message={
          cameraPermissionError ??
          t('app.pairScan.allowCameraOrPaste', 'Allow the camera to scan, or paste the code.')
        }
        secondaryAction={pasteAction}
        action={
          canAskCamera
            ? {
                label: t('app.pairScan.allowCamera', 'Allow camera'),
                onPress: () => void requestCameraPermission()
              }
            : {
                label: t('app.pairScan.openSettings', 'Open Settings'),
                onPress: () => void openCameraSettings()
              }
        }
        bottomInset={insets.bottom}
      />
    )
  } else {
    body = (
      <View style={styles.camera} onLayout={handleCameraLayout}>
        {/* Pause camera behind paste sheet to save power and prevent unnoticed scans. */}
        {permission?.granted && !pasteVisible ? (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarCodeScanned}
            />
            <ScanReticle size={reticleSize} decoded={decoded} />
          </>
        ) : null}
        <View style={[styles.cameraFoot, { paddingBottom: insets.bottom + spacing.lg }]}>
          <CameraFootFade />
          <Text style={styles.cameraHint}>
            {t('app.pairScan.pointAtCode', 'Point at the code in Mio on your computer')}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.cameraPaste, pressed && pressedStyle]}
            onPress={() => setPasteVisible(true)}
            accessibilityRole="button"
          >
            <ClipboardIcon size={17} color={CAMERA_INK} strokeWidth={2} />
            <Text style={styles.cameraPasteLabel}>{pasteAction.label}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <View ref={setRootRef} style={[styles.container, { paddingTop: insets.top }]}>
      <NavBar
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('common.back', 'Back')}
            onPress={() => router.back()}
          />
        }
        title={status === 'scanning' ? t('app.pairScan.scanCode', 'Scan code') : undefined}
      />
      {body}
      <TextInputModal
        visible={pasteVisible}
        title={t('app.pairScan.pasteCodeTitle', 'Paste pairing code')}
        message={t(
          'app.pairScan.pasteCodeMessage',
          'Copy the code shown under the QR on your computer.'
        )}
        placeholder={t(
          'app.pairScan.pasteCodePlaceholder',
          'mio://pair?code=... or paste the code'
        )}
        onSubmit={handlePasteSubmit}
        onCancel={() => setPasteVisible(false)}
      />
    </View>
  )
}

// The camera never takes the app's theme: what sits on it is light text over a dark fade.
function CameraFootFade() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="pair-scan-foot-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#000000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000000" stopOpacity={0.6} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#pair-scan-foot-fade)" />
      </Svg>
    </View>
  )
}

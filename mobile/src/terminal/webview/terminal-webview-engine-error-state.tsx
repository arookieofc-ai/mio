import { useCallback, useState } from 'react'
import { CircleAlert } from 'lucide-react-native'
import { StyleSheet, View } from 'react-native'
import { translate } from '../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'

export type NativeWebViewEngineEvent = {
  readonly nativeEvent?: object
}

type TerminalWebViewEngineErrorOverlayProps = {
  readonly message: string
  readonly onReload: () => void
}

export function useTerminalWebViewEngineErrorState(onEngineError?: (message: string) => void) {
  const [engineError, setEngineError] = useState<string | null>(null)
  const clearEngineError = useCallback(() => setEngineError(null), [])
  const reportEngineError = useCallback(
    (message: string, fatal: boolean) => {
      onEngineError?.(message)
      console.warn('[terminal-webview] engine error', message)
      if (fatal) {
        // Keep the first fatal cause; later watchdog/cascade reports are less specific until clearEngineError resets it.
        setEngineError((previous) => previous ?? message)
      }
    },
    [onEngineError]
  )
  const reportNativeEngineError = useCallback(
    (context: string, event?: NativeWebViewEngineEvent) => {
      reportEngineError(describeNativeWebViewEngineError(context, event), true)
    },
    [reportEngineError]
  )
  return { clearEngineError, engineError, reportEngineError, reportNativeEngineError }
}

export function describeNativeWebViewEngineError(
  context: string,
  event?: NativeWebViewEngineEvent
): string {
  const native = event?.nativeEvent
  const parts = [context]
  const description = native && 'description' in native ? native.description : undefined
  const statusCode = native && 'statusCode' in native ? native.statusCode : undefined
  const code = native && 'code' in native ? native.code : undefined
  const domain = native && 'domain' in native ? native.domain : undefined
  const didCrash = native && 'didCrash' in native ? native.didCrash : undefined
  if (typeof description === 'string') {
    parts.push(description)
  }
  if (typeof statusCode === 'number') {
    parts.push(
      translate('terminal.webviewEngineErrorState.status', 'status {{statusCode}}', { statusCode })
    )
  }
  if (typeof code === 'number') {
    parts.push(translate('terminal.webviewEngineErrorState.code', 'code {{code}}', { code }))
  }
  if (typeof domain === 'string') {
    parts.push(domain)
  }
  if (didCrash === true) {
    parts.push(translate('terminal.webviewEngineErrorState.rendererCrashed', 'renderer crashed'))
  }
  return parts.join(' - ')
}

export function TerminalWebViewEngineErrorOverlay({
  message,
  onReload
}: TerminalWebViewEngineErrorOverlayProps) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  // The engine's own words stay one tap away for support, not in the sentence.
  return (
    <View style={styles.errorOverlay}>
      <MobileStateView
        icon={CircleAlert}
        title={t('terminal.webviewEngineErrorState.title', 'Terminal failed to load')}
        message={t(
          'terminal.webviewEngineErrorState.message',
          'The session on your computer is still running.'
        )}
        details={message}
        action={{ label: t('common.retry', 'Retry'), onPress: onReload }}
      />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  errorOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.bgBase
  }
}))

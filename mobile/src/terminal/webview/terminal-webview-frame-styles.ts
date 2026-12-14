import { StyleSheet } from 'react-native'
import { paletteForScheme } from '../../theme/mobile-theme'

const TERMINAL_BG = paletteForScheme('dark').terminalBg

const terminalFrame = () => ({ flex: 1, backgroundColor: TERMINAL_BG })

export const TERMINAL_WEBVIEW_FRAME_STYLES = StyleSheet.create({
  container: terminalFrame(),
  webview: terminalFrame()
})

import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { sliceAtCodeUnitLimit } from '../../../src/shared/text/surrogate-safe-text-slice'
const PLACEHOLDER_MOBILE_LABEL = /^(?:Mobile(?: Device)?|Mio Mobile|Unknown)$/i
const DATE_MOBILE_LABEL =
  /^Mobile (?:\p{L}{1,4}\.?\p{Zs}?)?\p{N}+[\p{P}\p{Zs}\p{Cf}年月日년월일]+\p{N}+[\p{P}\p{Zs}\p{Cf}年月日년월일]+\p{N}+[\p{P}\p{Zs}\p{Cf}年月日년월일]*(?:\p{L}{1,3}\.?)?$/u
const GENERIC_DEVICE_TYPE_LABEL = /^(?:iPhone|iPad|Android)$/i

function isPlaceholderMobileDeviceLabel(label: string): boolean {
  const trimmed = label.trim()
  return (
    trimmed.length === 0 ||
    PLACEHOLDER_MOBILE_LABEL.test(trimmed) ||
    DATE_MOBILE_LABEL.test(trimmed)
  )
}

function isGenericMobileDeviceLabel(label: string): boolean {
  const trimmed = label.trim()
  return isPlaceholderMobileDeviceLabel(trimmed) || GENERIC_DEVICE_TYPE_LABEL.test(trimmed)
}

export function resolveMobileDeviceLabel(): string {
  const constantName = typeof Constants?.deviceName === 'string' ? Constants.deviceName.trim() : ''
  if (constantName && !isGenericMobileDeviceLabel(constantName)) {
    return sliceAtCodeUnitLimit(constantName, 64)
  }
  const constants: object | null =
    Platform?.constants && typeof Platform.constants === 'object' ? Platform.constants : null
  if (Platform?.OS === 'android') {
    const model =
      constants && 'Model' in constants && typeof constants.Model === 'string'
        ? constants.Model.trim()
        : ''
    return model && !isPlaceholderMobileDeviceLabel(model)
      ? sliceAtCodeUnitLimit(model, 64)
      : 'Android'
  }
  if (Platform?.OS === 'ios') {
    return constants && 'interfaceIdiom' in constants && constants.interfaceIdiom === 'pad'
      ? 'iPad'
      : 'iPhone'
  }
  return 'Mio Mobile'
}

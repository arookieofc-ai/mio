import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { deletePairingKeychainItem } from './pairing-keychain'

// SecureStore keys must match [A-Za-z0-9._-].
const DEVICE_KEY_PREFIX = 'mio.host-device-key.'

export async function deleteHostDeviceKey(hostId: string): Promise<void> {
  if (Platform.OS === 'web') {
    return
  }
  await deletePairingKeychainItem(`${DEVICE_KEY_PREFIX}${hostId}`)
  try {
    await AsyncStorage.removeItem(`mio.reported-device-label.${hostId}`)
  } catch {
    // Ignore cleanup failures.
  }
}

import { Animated, Easing, Platform } from 'react-native'

// Why: web has no native driver.
const useNativeDriver = Platform.OS !== 'web'

export function progressTiming(value: Animated.Value, toValue: number, duration: number) {
  return Animated.timing(value, {
    toValue,
    duration,
    easing: Easing.out(Easing.quad),
    isInteraction: false,
    useNativeDriver
  })
}

import { Image } from 'react-native'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

type Props = {
  size?: number
  color?: string
}

export function MioLogo({ size = 24, color }: Props) {
  const colors = useMobileColors()
  return (
    <Image
      source={require('../../../assets/splash-icon.png')}
      resizeMode="contain"
      accessible={false}
      style={{ width: size * (400 / 255), height: size, tintColor: color ?? colors.textPrimary }}
    />
  )
}

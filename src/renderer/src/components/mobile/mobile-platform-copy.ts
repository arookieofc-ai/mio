import type { Platform } from './MobileHero'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type InstallCopy = { ctaLabel: string; url: string }

export const ANDROID_INSTALL_GUIDE_URL =
  'https://github.com/arookieofc/mio/blob/main/docs/site/content/docs/android-apk.mdx'

export function getInstallCopy(platform: Platform, t: Translate = translate): InstallCopy {
  return platform === 'ios'
    ? {
        ctaLabel: t(
          'auto.components.mobile.mobile.platform.copy.openAppStore',
          'Open Mio Releases'
        ),
        url: 'https://github.com/arookieofc/mio/releases'
      }
    : {
        ctaLabel: t('auto.components.mobile.mobile.platform.copy.downloadApk', 'Open Mio Releases'),
        url: 'https://github.com/arookieofc/mio/releases'
      }
}

import {
  Bell,
  Globe,
  Info,
  LifeBuoy,
  MessageSquare,
  Mic,
  Shield,
  SunMoon,
  Terminal,
  Wrench
} from 'lucide-react-native'
import type { MobileSettingsMenuItem } from './mobile-settings-menu'
import type { Translate } from '../i18n/mobile-i18n'

const SETTINGS_PAGE_PATHS = {
  appearance: '/appearance-settings',
  notifications: '/notifications',
  voice: '/voice-settings',
  terminal: '/terminal-settings',
  nativeChat: '/native-chat-settings',
  browser: '/browser-settings',
  troubleshoot: '/troubleshoot',
  about: '/about'
}

type Page = keyof typeof SETTINGS_PAGE_PATHS
type Icon = MobileSettingsMenuItem['icon']
type PushPage = (route: string) => void

function pageRow(push: PushPage, id: Page, label: string, icon: Icon, value?: string) {
  const path = SETTINGS_PAGE_PATHS[id]
  const onPress = () => push(path)
  return id === 'appearance' || id === 'about'
    ? { id, label, icon, value, onPress }
    : { id, label, icon, onPress }
}

/** Settings' rows in three groups: how the app looks and sounds, its surfaces, then help. */
export function mobileSettingsMenuGroups({
  push,
  openExternal,
  appearanceValue,
  aboutValue,
  t
}: {
  push: PushPage
  openExternal: (url: string) => void
  appearanceValue?: string
  aboutValue?: string
  t: Translate
}): [MobileSettingsMenuItem[], MobileSettingsMenuItem[], MobileSettingsMenuItem[]] {
  return [
    [
      pageRow(
        push,
        'appearance',
        t('settings.menuItems.appearance', 'Appearance'),
        SunMoon,
        appearanceValue
      ),
      pageRow(push, 'notifications', t('settings.menuItems.notifications', 'Notifications'), Bell),
      pageRow(push, 'voice', t('settings.menuItems.voice', 'Voice'), Mic)
    ],
    [
      pageRow(push, 'terminal', t('settings.menuItems.terminal', 'Terminal'), Terminal),
      pageRow(push, 'nativeChat', t('settings.menuItems.chat', 'Chat'), MessageSquare),
      pageRow(push, 'browser', t('settings.menuItems.browser', 'Browser'), Globe)
    ],
    [
      pageRow(
        push,
        'troubleshoot',
        t('settings.menuItems.troubleshooting', 'Troubleshooting'),
        Wrench
      ),
      pageRow(push, 'about', t('settings.menuItems.about', 'About'), Info, aboutValue),
      {
        id: 'privacyPolicy',
        label: t('settings.menuScreen.privacyPolicy', 'Privacy policy'),
        icon: Shield,
        external: true,
        onPress: () => openExternal('https://orca.dev/privacy')
      },
      {
        id: 'support',
        label: t('settings.menuScreen.support', 'Support'),
        icon: LifeBuoy,
        external: true,
        onPress: () => openExternal('https://github.com/arookieofc/mio/issues')
      }
    ]
  ]
}

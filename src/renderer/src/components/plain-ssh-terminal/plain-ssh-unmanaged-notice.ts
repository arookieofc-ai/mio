import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function plainSshUnmanagedNotice(t: Translate = translate): string {
  return t(
    'auto.components.plainSshTerminal.unmanaged',
    'Plain SSH — unmanaged. Not a Mio workspace: agents and tabs here aren’t tracked, and this terminal isn’t restored. Closing it ends the SSH session.'
  )
}

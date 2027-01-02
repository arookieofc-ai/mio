import { MIO_BROWSER_CLI_COMMAND_KEYS } from '../../shared/browser/automation/mio-browser-cli-commands'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

function browserGroup(
  name: keyof typeof MIO_BROWSER_CLI_COMMAND_KEYS,
  load: HandlerGroup['load']
): HandlerGroup {
  return { name, keys: MIO_BROWSER_CLI_COMMAND_KEYS[name], load }
}

export const BROWSER_HANDLER_GROUPS: readonly HandlerGroup[] = [
  browserGroup(
    'browser-extension',
    async () => (await import('./browser-extension.js')).BROWSER_EXTENSION_HANDLERS
  ),
  browserGroup(
    'browser-identity',
    async () => (await import('./browser-identity.js')).BROWSER_IDENTITY_HANDLERS
  ),
  browserGroup('browser-nav', async () => (await import('./browser-nav.js')).BROWSER_NAV_HANDLERS),
  browserGroup(
    'browser-interact',
    async () => (await import('./browser-interact.js')).BROWSER_INTERACT_HANDLERS
  ),
  browserGroup('browser-tab', async () => (await import('./browser-tab.js')).BROWSER_TAB_HANDLERS),
  browserGroup(
    'browser-profile',
    async () => (await import('./browser-profile.js')).BROWSER_PROFILE_HANDLERS
  ),
  browserGroup(
    'browser-cookie',
    async () => (await import('./browser-cookie.js')).BROWSER_COOKIE_HANDLERS
  ),
  browserGroup(
    'browser-capture',
    async () => (await import('./browser-capture.js')).BROWSER_CAPTURE_HANDLERS
  ),
  browserGroup('browser-env', async () => (await import('./browser-env.js')).BROWSER_ENV_HANDLERS),
  browserGroup(
    'browser-storage',
    async () => (await import('./browser-storage.js')).BROWSER_STORAGE_HANDLERS
  )
]

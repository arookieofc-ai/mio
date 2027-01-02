import type {
  BrowserGeolocationResult,
  BrowserViewportResult
} from '../../shared/browser/runtime/runtime-browser-contracts'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import {
  getOptionalStringFlag,
  getOptionalStringFlagAllowingEmpty,
  getPresentStringFlag,
  getRequiredFiniteNumber,
  getRequiredPositiveNumber,
  getRequiredStringFlag,
  getRequiredStringFlagAllowingEmpty
} from '../arguments/flags'
import { pageAction, pageRequest, stringAction } from './browser-page-action'

function optionalPositiveNumber(flags: HandlerContext['flags'], name: string): number | undefined {
  const raw = getOptionalStringFlag(flags, name)
  return raw ? getRequiredPositiveNumber(flags, name) : undefined
}

export const BROWSER_ENV_HANDLERS: Record<string, CommandHandler> = {
  viewport: pageAction<BrowserViewportResult>(
    'browser.viewport',
    (v) => `Viewport set to ${v.width}×${v.height}${v.mobile ? ' (mobile)' : ''}`,
    (flags) => {
      const width = getRequiredPositiveNumber(flags, 'width')
      const height = getRequiredPositiveNumber(flags, 'height')
      const deviceScaleFactor = optionalPositiveNumber(flags, 'scale')
      return {
        width,
        height,
        ...(deviceScaleFactor !== undefined ? { deviceScaleFactor } : {}),
        ...(flags.has('mobile') ? { mobile: true } : {})
      }
    }
  ),
  geolocation: pageAction<BrowserGeolocationResult>(
    'browser.geolocation',
    (v) => `Geolocation set to ${v.latitude}, ${v.longitude}`,
    (flags) => {
      const latitude = getRequiredFiniteNumber(flags, 'latitude')
      const longitude = getRequiredFiniteNumber(flags, 'longitude')
      const accuracy = optionalPositiveNumber(flags, 'accuracy')
      return { latitude, longitude, ...(accuracy !== undefined ? { accuracy } : {}) }
    }
  ),
  'set device': stringAction(
    'browser.setDevice',
    'name',
    (_, name) => `Device emulation set to ${name}`
  ),
  'set offline': pageRequest('browser.setOffline', ({ flags }) => {
    const state = getPresentStringFlag(flags, 'state')
    return {
      params: { state },
      format: () => `Offline mode ${state ?? 'toggled'}`
    }
  }),
  'set headers': stringAction('browser.setHeaders', 'headers', () => 'Extra HTTP headers set'),
  'set credentials': pageRequest('browser.setCredentials', ({ flags }) => {
    const user = getRequiredStringFlag(flags, 'user')
    // HTTP basic auth permits empty passwords.
    const pass = getRequiredStringFlagAllowingEmpty(flags, 'pass')
    return {
      params: { user, pass },
      format: () => `HTTP auth credentials set for ${user}`
    }
  }),
  'set media': pageAction(
    'browser.setMedia',
    () => 'Media preferences set',
    (flags) => ({
      colorScheme: getOptionalStringFlag(flags, 'color-scheme'),
      reducedMotion: getOptionalStringFlag(flags, 'reduced-motion')
    })
  ),
  'clipboard read': pageAction('browser.clipboardRead', (v) => JSON.stringify(v, null, 2)),
  'clipboard write': stringAction('browser.clipboardWrite', 'text', () => 'Clipboard updated'),
  'dialog accept': pageAction(
    'browser.dialogAccept',
    () => 'Dialog accepted',
    (flags) => ({
      text: getOptionalStringFlagAllowingEmpty(flags, 'text')
    })
  ),
  'dialog dismiss': pageAction('browser.dialogDismiss', () => 'Dialog dismissed')
}

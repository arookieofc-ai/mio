import { z } from 'zod'
import { lazyZodExtender, lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  BrowserTarget,
  ExpectUrlBrowserTarget,
  OptionalBoolean,
  OptionalFiniteNumber,
  OptionalPlainString,
  requiredString
} from '../rpc-param-primitives'

export * from './browser-interaction-params'

const extendBrowserTarget = lazyZodExtender(() => BrowserTarget)

export const CookieGet = extendBrowserTarget(() => ({
  url: OptionalPlainString
}))

export const CookieSet = extendBrowserTarget(() => ({
  name: z.custom<string>((v) => typeof v === 'string' && v.length > 0, {
    message: 'Missing name or value'
  }),
  value: z.custom<string>((v) => typeof v === 'string', {
    message: 'Missing name or value'
  }),
  domain: OptionalPlainString,
  path: OptionalPlainString,
  secure: OptionalBoolean,
  httpOnly: OptionalBoolean,
  sameSite: OptionalPlainString,
  expires: OptionalFiniteNumber
}))

export const CookieDelete = extendBrowserTarget(() => ({
  name: requiredString('Missing cookie name'),
  domain: OptionalPlainString,
  url: OptionalPlainString
}))

export const Viewport = extendBrowserTarget(() => ({
  width: z.custom<number>((v) => typeof v === 'number' && v > 0, {
    message: 'Width and height must be positive numbers'
  }),
  height: z.custom<number>((v) => typeof v === 'number' && v > 0, {
    message: 'Width and height must be positive numbers'
  }),
  deviceScaleFactor: OptionalFiniteNumber,
  mobile: OptionalBoolean
}))

export const Geolocation = extendBrowserTarget(() => ({
  latitude: z.custom<number>((v) => typeof v === 'number', {
    message: 'Missing latitude or longitude'
  }),
  longitude: z.custom<number>((v) => typeof v === 'number', {
    message: 'Missing latitude or longitude'
  }),
  accuracy: OptionalFiniteNumber
}))

export const InterceptEnable = extendBrowserTarget(() => ({
  patterns: z
    .unknown()
    .transform((v) => (Array.isArray(v) ? (v as string[]) : undefined))
    .pipe(z.union([z.array(z.string()), z.undefined()]))
    .optional()
}))

const extendExpectUrlBrowserTarget = lazyZodExtender(() => ExpectUrlBrowserTarget)

export const MouseXY = extendExpectUrlBrowserTarget(() => ({
  x: z.custom<number>((v) => typeof v === 'number', {
    message: 'Missing required x and y coordinates'
  }),
  y: z.custom<number>((v) => typeof v === 'number', {
    message: 'Missing required x and y coordinates'
  })
}))

const BROWSER_MOUSE_MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const

export const MouseModifiers = lazyZodSchema(() =>
  z
    .unknown()
    .transform((v) => (Array.isArray(v) ? v : undefined))
    .pipe(z.union([z.array(z.enum(BROWSER_MOUSE_MODIFIERS)), z.undefined()]))
    .optional()
)

// Older hosts strip `modifiers` from mouseDown/mouseUp, so a modified press arrives plain.
export const MouseButton = extendExpectUrlBrowserTarget(() => ({
  button: OptionalPlainString,
  modifiers: MouseModifiers
}))

export const MouseWheel = extendExpectUrlBrowserTarget(() => ({
  dy: z.custom<number>((v) => typeof v === 'number', {
    message: 'Missing required --dy'
  }),
  dx: OptionalFiniteNumber
}))

export const SetDevice = extendBrowserTarget(() => ({
  name: requiredString('Missing required --name')
}))

export const SetOffline = extendBrowserTarget(() => ({
  state: OptionalPlainString
}))

export const SetHeaders = extendBrowserTarget(() => ({
  headers: requiredString('Missing required --headers (JSON string)')
}))

export const SetCredentials = extendBrowserTarget(() => ({
  user: z.custom<string>((v) => typeof v === 'string' && v.length > 0, {
    message: 'Missing required --user and --pass'
  }),
  pass: z.custom<string>((v) => typeof v === 'string', {
    message: 'Missing required --user and --pass'
  })
}))

export const SetMedia = extendBrowserTarget(() => ({
  colorScheme: OptionalPlainString,
  reducedMotion: OptionalPlainString
}))

export const ClipboardWrite = extendBrowserTarget(() => ({
  text: requiredString('Missing required --text')
}))

export const DialogAccept = extendExpectUrlBrowserTarget(() => ({
  text: OptionalPlainString
}))

export const StorageKey = extendBrowserTarget(() => ({
  key: requiredString('Missing required --key')
}))

export const StorageKeyValue = extendExpectUrlBrowserTarget(() => ({
  key: z.custom<string>((v) => typeof v === 'string' && v.length > 0, {
    message: 'Missing required --key and --value'
  }),
  value: z.custom<string>((v) => typeof v === 'string', {
    message: 'Missing required --key and --value'
  })
}))

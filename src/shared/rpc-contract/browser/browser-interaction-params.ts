import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  BrowserTarget,
  ExpectUrlBrowserTarget,
  OptionalFiniteNumber,
  OptionalPlainString,
  OptionalString,
  requiredString,
  requiredStringAllowingEmpty
} from '../rpc-param-primitives'

const extendExpectUrlBrowserTarget = lazyZodExtender(() => ExpectUrlBrowserTarget)

export const Element = extendExpectUrlBrowserTarget(() => ({
  element: requiredString('Missing required --element')
}))

export const Goto = extendExpectUrlBrowserTarget(() => ({
  url: requiredString('Missing required --url')
}))

export const Fill = extendExpectUrlBrowserTarget(() => ({
  element: requiredString('Missing required --element'),
  value: requiredStringAllowingEmpty('Missing required --value')
}))

export const Type = extendExpectUrlBrowserTarget(() => ({
  input: requiredString('Missing required --input')
}))

export const Select = extendExpectUrlBrowserTarget(() => ({
  element: requiredString('Missing required --element'),
  value: z.custom<string>((v) => typeof v === 'string', {
    message: 'Missing required --value'
  })
}))

export const Scroll = extendExpectUrlBrowserTarget(() => ({
  direction: z.custom<'up' | 'down'>((v) => v === 'up' || v === 'down', {
    message: 'Missing required --direction (up or down)'
  }),
  amount: z
    .unknown()
    .transform((v) => (typeof v === 'number' && v > 0 ? v : undefined))
    .pipe(z.union([z.number(), z.undefined()]))
    .optional()
}))

const extendBrowserTarget = lazyZodExtender(() => BrowserTarget)

export const FullScreenshot = extendBrowserTarget(() => ({
  format: z
    .unknown()
    .optional()
    .transform((v) => (v === 'jpeg' ? 'jpeg' : 'png'))
    .pipe(z.enum(['png', 'jpeg']))
}))

export const Eval = extendExpectUrlBrowserTarget(() => ({
  expression: requiredString('Missing required --expression')
}))

export const TabList = lazyZodObject(() => ({ worktree: OptionalString }))

// Require exactly one of index/page. Opt-in focus reveals only within the current worktree;
// other worktrees silently stage selection so parallel agents cannot steal the screen.
export const TabSwitch = lazyZodSchema(() =>
  BrowserTarget.extend({
    index: z
      .unknown()
      .transform((v) => (typeof v === 'number' ? v : undefined))
      .pipe(z.union([z.number(), z.undefined()]))
      .optional(),
    focus: z.boolean().optional()
  }).refine(
    (val) => {
      if (val.page !== undefined) {
        return true
      }
      return val.index !== undefined && Number.isInteger(val.index) && val.index >= 0
    },
    { message: 'Missing required --index (non-negative integer) or --page' }
  )
)

export const TabShow = lazyZodObject(() => ({
  page: requiredString('Missing required --page'),
  worktree: OptionalString
}))

export const TabCurrent = lazyZodObject(() => ({ worktree: OptionalString }))

export const TabClose = lazyZodObject(() => ({
  index: z
    .unknown()
    .transform((v) => (typeof v === 'number' ? v : undefined))
    .pipe(z.union([z.number(), z.undefined()]))
    .optional(),
  page: OptionalString,
  worktree: OptionalString
}))

export const TabSetProfile = extendBrowserTarget(() => ({
  profileId: requiredString('Missing required --profile')
}))

export const TabProfileClone = extendBrowserTarget(() => ({
  profileId: requiredString('Missing required --profile')
}))

export const ProfileDelete = lazyZodObject(() => ({
  profileId: requiredString('Missing required --profile')
}))

export const ProfileSetDefault = lazyZodObject(() => ({
  profileId: z.string().min(1, 'Missing required --profile').nullable()
}))

export const ProfileClearGoogleCookies = lazyZodSchema(() =>
  ProfileDelete.extend({
    executorRuntimeId: z.string().min(1)
  })
)

export const ProfileClearCookies = ProfileClearGoogleCookies

export const ProfileImportFromBrowser = lazyZodObject(() => ({
  profileId: requiredString('Missing required --profile'),
  browserFamily: requiredString('Missing required --browser-family'),
  browserProfile: OptionalString,
  supportsPartitionSkippedCookies: z.literal(true).optional()
}))

export const Drag = extendExpectUrlBrowserTarget(() => ({
  from: requiredString('Missing required --from and --to element refs'),
  to: requiredString('Missing required --from and --to element refs')
}))

export const Upload = extendExpectUrlBrowserTarget(() => ({
  element: requiredString('Missing required --element and --files'),
  files: z.custom<string[]>(
    (v) => Array.isArray(v) && v.length > 0 && v.every((f) => typeof f === 'string'),
    { message: 'Missing required --element and --files' }
  )
}))

export const Wait = extendBrowserTarget(() => ({
  selector: OptionalPlainString,
  timeout: z
    .unknown()
    .transform((v) => (typeof v === 'number' && v > 0 ? v : undefined))
    .pipe(z.union([z.number(), z.undefined()]))
    .optional(),
  text: OptionalPlainString,
  url: OptionalPlainString,
  load: OptionalPlainString,
  fn: OptionalPlainString,
  state: OptionalPlainString
}))

export const Check = extendExpectUrlBrowserTarget(() => ({
  element: requiredString('Missing required --element'),
  checked: z
    .unknown()
    .optional()
    .transform((v) => (v === undefined ? true : v))
    .pipe(z.boolean())
}))

export const Keypress = extendExpectUrlBrowserTarget(() => ({
  key: requiredString('Missing required --key')
}))

export const SelectorPath = extendExpectUrlBrowserTarget(() => ({
  selector: requiredString('Missing required --selector and --path'),
  path: requiredString('Missing required --selector and --path')
}))

export const Highlight = extendBrowserTarget(() => ({
  selector: requiredString('Missing required --selector')
}))

export const Exec = extendBrowserTarget(() => ({
  command: requiredString('Missing required --command'),
  // A local caller's directory (and legacy WSL distro), so file operands resolve as it typed them.
  cwd: OptionalString,
  wslDistro: OptionalString
}))

export const Get = extendBrowserTarget(() => ({
  what: requiredString('Missing required --what'),
  selector: OptionalString
}))

export const Is = extendBrowserTarget(() => ({
  what: z.custom<string>((v) => typeof v === 'string' && v.length > 0, {
    message: 'Missing required --what and --element'
  }),
  selector: z.custom<string>((v) => typeof v === 'string' && v.length > 0, {
    message: 'Missing required --what and --element'
  })
}))

export const KeyboardInsert = extendExpectUrlBrowserTarget(() => ({
  text: requiredString('Missing required --text')
}))

export const LimitParam = extendBrowserTarget(() => ({
  limit: OptionalFiniteNumber
}))

export const Find = extendExpectUrlBrowserTarget(() => ({
  locator: requiredString('Missing required --locator, --value, and --action'),
  value: requiredString('Missing required --locator, --value, and --action'),
  action: requiredString('Missing required --locator, --value, and --action'),
  text: OptionalString
}))

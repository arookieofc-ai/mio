import { expect, it } from 'vitest'
import {
  redactSecretLike,
  sanitizeCrashReportBreadcrumbs,
  sanitizeCrashReportString
} from './crash-report-redaction'

it('redacts env-style secret assignments whose key word has a prefix', () => {
  expect(
    redactSecretLike(
      'NOTION_TOKEN=ntn_abc123 MY_API_KEY=k1 DB_PASSWORD=p AWS_SECRET_ACCESS_KEY=s private_key: pk access-key=ak'
    )
  ).toBe(
    'NOTION_TOKEN=[redacted] MY_API_KEY=[redacted] DB_PASSWORD=[redacted] AWS_SECRET_ACCESS_KEY=[redacted] private_key=[redacted] access-key=[redacted]'
  )
})

it('leaves prose and non-secret assignments alone', () => {
  const text =
    'max_tokens=4096 used; MY_TOKEN_COUNT is 3; sort_key=name; mytoken=abc; the secret is out'
  expect(redactSecretLike(text)).toBe(text)
})

it('redacts Slack xoxe- refresh tokens', () => {
  expect(redactSecretLike('refresh xoxe-1-made-up-example-token')).toBe('refresh [redacted-secret]')
})

it('caps without splitting an emoji that straddles the limit', () => {
  const sanitized = sanitizeCrashReportString(`${'a'.repeat(239)}\u{1F600}tail`)

  expect(sanitized).toBe(`${'a'.repeat(239)}...`)
})

it('caps a breadcrumb name and origin without splitting an emoji', () => {
  const [breadcrumb] = sanitizeCrashReportBreadcrumbs([
    {
      createdAt: '2026-01-01T00:00:00.000Z',
      name: `${'a'.repeat(79)}\u{1F600}tail`,
      origin: `${'b'.repeat(79)}\u{1F600}tail`
    }
  ])!

  expect(breadcrumb.name).toBe('a'.repeat(79))
  expect(breadcrumb.origin).toBe('b'.repeat(79))
})

it.each([
  ['an unquoted uppercase scheme', 'at f (FILE:///Users/alice/secret.log)'],
  ['an unquoted mixed-case scheme', 'at f (File:///home/alice/secret.log)'],
  ['a double-quoted uppercase scheme', 'opened "FILE:///Users/alice/My Docs/a.log" ok'],
  ['a single-quoted file URL', "opened 'file:///Users/alice/My Docs/a.log' ok"],
  ['a backtick-quoted file URL', 'opened `file:///Users/alice/My Docs/a.log` ok'],
  ['a two-slash file URL', 'at f (file://Users/alice/secret.log)'],
  ['a two-slash Windows file URL', 'at f (file://C:/Users/alice/secret.log)'],
  ['a backslash-separated file URL', 'at f (file://\\Users\\alice\\secret.log)'],
  ['a localhost authority', 'at f (file://localhost/Users/alice/secret.log)'],
  ['a host/share authority', 'at f (file://nas.corp.local/finance/alice/pay.xlsx)']
])('redacts file:// URLs: %s', (_case, value) => {
  expect(sanitizeCrashReportString(value, 4_000)).not.toContain('alice')
})

it.each([
  [
    'darwin',
    'at _i (file:///Users/alice/Orca.app/out/renderer/assets/Terminal-CHo8p2a1.js:1:7269)'
  ],
  ['linux', 'at _i (file:///home/alice/.local/share/orca/assets/client-CXJwj0PF.js:8:27510)'],
  ['win32 URL', 'at _i (file:///C:/Users/alice/AppData/orca/assets/Terminal-CHo8p2a1.js:1:7269)'],
  ['win32 backslash', 'at _i (C:\\Users\\alice\\AppData\\orca\\Terminal-CHo8p2a1.js:1:7269)']
])('redacts a %s stack frame whole', (_platform, frame) => {
  expect(sanitizeCrashReportString(frame, 4_000)).toBe('at _i ([redacted-path])')
})

it('leaves bare file:// in prose alone and does not cross newlines in quoted file URLs', () => {
  const prose = 'use the file:// scheme for local paths'
  expect(sanitizeCrashReportString(prose, 4_000)).toBe(prose)

  const multiline = sanitizeCrashReportString('"file:///Users/alice/a.log\nkeep this line"', 4_000)
  expect(multiline).toContain('keep this line')
  expect(multiline).not.toContain('alice')
})
<<<<<<< HEAD
=======

it('redacts forward-slash Windows drive and home paths without touching tilde prose', () => {
  const winInput = [
    'open "C:/Users/alice/My Projects/secret-repo/a.log",',
    'C:/secret.txt and C:/Users/alice/My\\ Docs/b.log'
  ].join(' ')
  const winOut = sanitizeCrashReportString(winInput, 4_000)
  expect(winOut).toBe('open [redacted-path], [redacted-path] and [redacted-path]')
  expect(sanitizeCrashReportString(winOut, 4_000)).toBe(winOut)

  const homeInput = [
    'read ~\\acme\\secret.txt and ~/secret.txt and',
    '"~/My Notes/a.txt", \'~\\My Docs\\b.txt\', `~/My Notes/c.txt` and ~/My\\ Notes/d.txt'
  ].join(' ')
  const homeOut = sanitizeCrashReportString(homeInput, 4_000)
  expect(homeOut).toBe(
    'read [redacted-path] and [redacted-path] and [redacted-path], [redacted-path], [redacted-path] and [redacted-path]'
  )
  expect(sanitizeCrashReportString(homeOut, 4_000)).toBe(homeOut)

  const prose =
    'created ~/.codex, bare ~ and ~user, approx ~5/10, a~/b, a~\\b and https://example.com/~/docs'
  expect(sanitizeCrashReportString(prose, 4_000)).toBe(prose)
})

it('never shows a secret that follows or is glued to a path', () => {
  expect(sanitizeCrashReportString('cwd C:\\Users\\alice\\ failed to open')).toBe(
    'cwd [redacted-path] failed to open'
  )
  const token = 'a1b2c3d4e5f6g7h8i9j0k1l2'
  for (const [input, expected] of [
    ['cwd C:/Users/alice\\ password: hunter2 x', 'cwd [redacted-path] x'],
    ['cwd ~\\a\\ password: hunter2 x', 'cwd [redacted-path] x'],
    ['C:/app,password: hunter2 x', '[redacted-path] x'],
    ['"~/app failed, password="hunter2 abc"', '"[redacted-path] failed, password=[redacted]'],
    [`~/app,bearer ${token} x`, '[redacted-path] x'],
    ['password="C:/a b token=x y z"', 'password=[redacted]'],
    ['\\\\srv\\share\\f&~/My\\ Docs/a&token: ~/x', '[redacted-path] Docs/a&token=[redacted]']
  ]) {
    expect(sanitizeCrashReportString(input)).toBe(expected)
  }
})

it('redacts Google and Gemini API keys without touching lookalikes', () => {
  const key = ['AIza', 'SyA1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q'].join('')
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${key}&alt=json`
  const expected =
    'https://generativelanguage.googleapis.com/v1beta/models?key=[redacted-secret]&alt=json'
  expect(containsSecretLike(url)).toBe(true)
  expect(redactSecretLike(url)).toBe(expected)
  expect(sanitizeCrashReportString(url)).toBe(expected)

  const prose = `short AIzaShort123 prefix my${key} long ${key}X`
  expect(containsSecretLike(prose)).toBe(false)
  expect(redactSecretLike(prose)).toBe(prose)
  expect(sanitizeCrashReportString(prose)).toBe(prose)
})

it('redacts xAI API keys without touching lookalikes', () => {
  const key = ['xai', 'a1B2c3D4e5F6g7H8i9J0'.repeat(4)].join('-')
  const text = `grok failed with ${key}.`
  const expected = 'grok failed with [redacted-secret].'
  expect(containsSecretLike(text)).toBe(true)
  expect(redactSecretLike(text)).toBe(expected)
  expect(sanitizeCrashReportString(text)).toBe(expected)

  const prose = `@xai-official/grok xai-grok-cli my${key}`
  expect(containsSecretLike(prose)).toBe(false)
  expect(redactSecretLike(prose)).toBe(prose)
})

it('redacts bare JWTs in crash reports and secret checks without touching lookalikes', () => {
  const jwt = ['eyJFAKEheader01', 'eyJFAKEpayload2', 'FAKE_signature-03'].join('.')
  const url = `https://example.com/callback?jwt=${jwt}&next=home`
  const expected = 'https://example.com/callback?jwt=[redacted-secret]&next=home'
  expect(containsSecretLike(url)).toBe(true)
  expect(redactSecretLike(url)).toBe(expected)
  expect(sanitizeCrashReportString(url)).toBe(expected)
  expect(sanitizeCrashReportString(expected)).toBe(expected)

  const prose = 'A JWT starts with eyJ and reads eyJshort.payload.sig'
  expect(containsSecretLike(prose)).toBe(false)
  expect(redactSecretLike(prose)).toBe(prose)
  expect(sanitizeCrashReportString(prose)).toBe(prose)
})
>>>>>>> 728d913ca66 (fix(observability): redact xAI (Grok) API keys in logs and crash reports (#91824))

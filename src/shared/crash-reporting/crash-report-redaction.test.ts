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

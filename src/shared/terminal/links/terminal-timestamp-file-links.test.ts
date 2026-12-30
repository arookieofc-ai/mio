import { expect, it } from 'vitest'
import { extractTerminalFileLinks } from './terminal-links'

it('keeps fractional timestamps and whole timezone offsets in terminal file links', () => {
  const links = extractTerminalFileLinks(
    'file:///tmp/2026-12-28T10:30:00.123-05:00 file:///tmp/2026-12-28T10:30:00.123+05:30 file:///tmp/2026-12-28T10:30:00.123456-05:30:12'
  )
  expect(
    links.map(({ displayText, pathText, line, column }) => [displayText, pathText, line, column])
  ).toEqual([
    ['file:///tmp/2026-12-28T10:30:00.123-05:00', '/tmp/2026-12-28T10:30:00.123-05:00', null, null],
    ['file:///tmp/2026-12-28T10:30:00.123+05:30', '/tmp/2026-12-28T10:30:00.123+05:30', null, null],
    [
      'file:///tmp/2026-12-28T10:30:00.123456-05:30:12',
      '/tmp/2026-12-28T10:30:00.123456-05:30',
      12,
      null
    ]
  ])

  const localLinks = extractTerminalFileLinks(
    '/tmp/2026-12-28T10:30:00.123-05:00 /tmp/2026-12-28T10:30:00.123+05:30 /tmp/2026-12-28T10:30:00.123456-05:30:12'
  )
  expect(
    localLinks.map(({ displayText, pathText, line, column }) => [
      displayText,
      pathText,
      line,
      column
    ])
  ).toEqual([
    ['/tmp/2026-12-28T10:30:00.123-05:00', '/tmp/2026-12-28T10:30:00.123-05:00', null, null],
    ['/tmp/2026-12-28T10:30:00.123+05:30', '/tmp/2026-12-28T10:30:00.123+05:30', null, null],
    ['/tmp/2026-12-28T10:30:00.123456-05:30:12', '/tmp/2026-12-28T10:30:00.123456-05:30', 12, null]
  ])
})

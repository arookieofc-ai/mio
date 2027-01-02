import { expect, it } from 'vitest'
import { readPlaceholderImageIds } from './placeholder-image-ids'

it('decodes Kitty placeholder foreground IDs across SGR forms, skipping resets and background colors', () => {
  const cell = '\u{10EEEE}'
  const ansi =
    [
      '\x1b[31m',
      '\x1b[0m',
      '\x1b[92m',
      '\x1b[48;5;99;38;5;200;58;2;1;2;3m',
      '\x1b[38;2;1;2;3m',
      '\x1b[48:2::9:9:9;38:2::4:5:6m',
      '\x1b[39m'
    ].join(cell) + cell

  expect([...readPlaceholderImageIds(ansi)]).toEqual([1, 10, 200, 0x010203, 0x040506])
})

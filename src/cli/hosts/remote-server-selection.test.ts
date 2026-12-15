import { describe, expect, it } from 'vitest'
import { followUpServerFlag } from './remote-server-selection'

describe('followUpServerFlag', () => {
  it('repeats the host selector in follow-up commands, including an explicit local pin', () => {
    const flags = (entries: [string, string | boolean][]) => new Map(entries)
    expect(followUpServerFlag(flags([['environment', 'build-server']]))).toBe(
      '--environment build-server'
    )
    expect(followUpServerFlag(flags([['environment', 'local']]))).toBe('--environment local')
    expect(followUpServerFlag(flags([['pairing-code', 'secret']]))).toBe(
      '--pairing-code <same code>'
    )
  })
})

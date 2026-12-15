import { describe, expect, it } from 'vitest'
import { refuseOtherSource } from './slack'

const NOT_SLACK = '`mio slack` works only in Slack.'

describe('Slack references from other sources', () => {
  it.each(['STA-335', '4K-12', 'linear:org:ENG-1', 'stablyai/mio#12'])('refuses %s', (ref) => {
    expect(() => refuseOtherSource(ref)).toThrow(NOT_SLACK)
  })

  it.each(['2026-09', 'team-2'])('keeps %s available as a Slack place', (ref) => {
    expect(() => refuseOtherSource(ref)).not.toThrow()
  })
})

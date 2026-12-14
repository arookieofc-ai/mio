import { describe, expect, it } from 'vitest'
import { getComputerClickActionFlags, getComputerWindowTargetFlags } from './computer-action-flags'

describe('computer action flags', () => {
  it.each(['window-id', 'window-index'])('rejects an empty --%s', (flag) => {
    expect(() => getComputerWindowTargetFlags(new Map([[flag, '']]))).toThrow(
      `Missing value for --${flag}`
    )
  })

  it('rejects an empty --mouse-button instead of defaulting to a left click', () => {
    const flags = new Map<string, string | boolean>([
      ['x', '10'],
      ['y', '20'],
      ['mouse-button', '']
    ])

    expect(() => getComputerClickActionFlags(flags)).toThrow(
      'Unsupported --mouse-button; expected left, right, or middle'
    )
  })
})

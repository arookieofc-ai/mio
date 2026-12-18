import { describe, expect, it } from 'vitest'
import { isDollarAmount } from './markdown-math-rules'

describe('dollar amount bodies', () => {
  it.each([
    ['5 for', true],
    ['5,000 now', true],
    ['5 (', true],
    ['15 /', true],
    ['2 + 2 = 4', false],
    ['5!', false],
    ['5 mol', true],
    [String.raw`5 \mathrm{mol}`, false],
    ['2 (3 + 4)', false],
    ['2 )3 + (4', true]
  ])('%s', (body, expected) => {
    expect(isDollarAmount(body)).toBe(expected)
  })
})

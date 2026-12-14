import { describe, expect, it } from 'vitest'
import { classifyChangedPathsRisk, orderWalkthroughPaths } from './change-risk-classification'

describe('classifyChangedPathsRisk', () => {
  it('classifies docs-only changes as L0, normal source as L1, and sensitive paths as L2', () => {
    expect(classifyChangedPathsRisk(['README.md', 'docs/guide.md'])).toEqual({
      level: 'L0',
      fileCount: 2
    })
    expect(classifyChangedPathsRisk(['src/ui/button.tsx', 'src/ui/button.test.tsx'])).toEqual({
      level: 'L1',
      fileCount: 2
    })
    expect(classifyChangedPathsRisk(['src/auth/token.ts', 'src/ui/button.tsx'])).toEqual({
      level: 'L2',
      fileCount: 2,
      reviewCount: 1,
      findings: [{ path: 'src/auth/token.ts', reason: 'protected-path' }]
    })
  })

  it('orders walkthrough paths with protected and contract files before implementation, tests, and docs', () => {
    expect(
      orderWalkthroughPaths([
        'README.md',
        'src/feature.test.ts',
        'src/feature.ts',
        'src/feature-types.ts',
        'src/auth/session.ts'
      ])
    ).toEqual([
      'src/auth/session.ts',
      'src/feature-types.ts',
      'src/feature.ts',
      'src/feature.test.ts',
      'README.md'
    ])
  })
})

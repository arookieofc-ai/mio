import { describe, expect, it } from 'vitest'
import {
  computeFactoryHealthMetrics,
  synthesizeFactoryReflectReport,
  type FactoryRunSample
} from './factory-reflect'

describe('factory-reflect', () => {
  it('returns no-change when recent runs are healthy with no recurring failures', () => {
    const healthyRuns: FactoryRunSample[] = [
      {
        runId: 'run-1',
        checkPassedFirstTry: true,
        repairRounds: 0,
        reviewVerdict: 'pass',
        reviewCategories: [],
        alignmentHolds: 0,
        failureReasons: []
      },
      {
        runId: 'run-2',
        checkPassedFirstTry: true,
        repairRounds: 0,
        reviewVerdict: 'pass',
        reviewCategories: ['style'],
        alignmentHolds: 1,
        failureReasons: []
      }
    ]

    const report = synthesizeFactoryReflectReport({
      samples: healthyRuns,
      intentCount: 2,
      skillDiagnostics: [{ name: 'release-check', status: 'ok', estimatedTokens: 320 }]
    })

    expect(report.verdict).toBe('no-change')
    expect(report.proposals).toEqual([])
    expect(report.metrics.firstPassRate).toBe(100)
    expect(report.metrics.reviewPassRate).toBe(100)
    expect(report.metrics.alignmentHolds).toBe(1)
  })

  it('proposes concrete improvements for recurring check failures, review categories, and error skills', () => {
    const noisyRuns: FactoryRunSample[] = [
      {
        runId: 'run-1',
        checkPassedFirstTry: false,
        repairRounds: 2,
        reviewVerdict: 'needs_changes',
        reviewCategories: ['error-handling'],
        alignmentHolds: 0,
        failureReasons: ['TypeScript check failed in src/auth']
      },
      {
        runId: 'run-2',
        checkPassedFirstTry: false,
        repairRounds: 1,
        reviewVerdict: 'needs_changes',
        reviewCategories: ['error-handling'],
        alignmentHolds: 1,
        failureReasons: ['TypeScript check failed in src/auth']
      }
    ]

    const metrics = computeFactoryHealthMetrics(noisyRuns)
    expect(metrics.firstPassRate).toBe(0)
    expect(metrics.avgRepairRounds).toBe(1.5)
    expect(metrics.reviewPassRate).toBe(0)

    const report = synthesizeFactoryReflectReport({
      samples: noisyRuns,
      intentCount: 0,
      skillDiagnostics: [{ name: 'huge-skill', status: 'error', estimatedTokens: 2600 }]
    })

    expect(report.verdict).toBe('propose')
    expect(report.skillWarnings).toBe(1)
    expect(report.proposals.map((proposal) => proposal.kind)).toEqual([
      'check-gate',
      'intent-rule',
      'skill-trim'
    ])
  })
})

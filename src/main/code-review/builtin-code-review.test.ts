import { describe, expect, it } from 'vitest'
import type { MagpieModelSummary } from '../../shared/magpie/magpie-types'
import {
  capReviewNits,
  evaluateCodeReviewVerdict,
  parseBatchReviewOutput
} from '../../shared/code-review/builtin-review-types'
import { chunkReviewFiles, parseUnifiedDiffScope } from './diff-review-scope'
import { selectHeterogeneousReviewModel } from './magpie-review-client'

function model(id: string, ownedBy: string, reasoning = true): MagpieModelSummary {
  return {
    id,
    displayName: id,
    ownedBy,
    magpieLabel: null,
    reasoning,
    reasoningLevels: [],
    contextWindow: 200_000,
    maxOutputTokens: 16_000,
    toolCall: true,
    modalities: ['text']
  }
}

describe('parseUnifiedDiffScope', () => {
  it('excludes lockfiles/secrets/binary diffs and annotates new-file line numbers', () => {
    const diff = [
      'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
      '--- a/pnpm-lock.yaml',
      '+++ b/pnpm-lock.yaml',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      'diff --git a/.env.local b/.env.local',
      '--- a/.env.local',
      '+++ b/.env.local',
      '@@ -1 +1 @@',
      '+SECRET=1',
      'diff --git a/src/auth/token.ts b/src/auth/token.ts',
      '--- a/src/auth/token.ts',
      '+++ b/src/auth/token.ts',
      '@@ -10,3 +10,4 @@ export function verify() {',
      '   const token = read()',
      '+  if (!token) return null',
      '   return token',
      ' }'
    ].join('\n')

    const scope = parseUnifiedDiffScope(diff)
    expect(scope.excluded).toEqual([
      { path: 'pnpm-lock.yaml', reason: 'lockfile' },
      { path: '.env.local', reason: 'secret' }
    ])
    expect(scope.selected.map((file) => file.path)).toEqual(['src/auth/token.ts'])
    expect([...scope.selected[0].changedLines]).toEqual([11])
    expect(scope.selected[0].numberedPatch).toContain('L11: +  if (!token) return null')
    expect(chunkReviewFiles(scope.selected)).toHaveLength(1)
  })
})

describe('parseBatchReviewOutput', () => {
  it('fails closed when a file in the batch is skipped by the reviewer', () => {
    const expected = new Map<string, ReadonlySet<number>>([
      ['src/a.ts', new Set([10])],
      ['src/b.ts', new Set([20])]
    ])
    const parsed = parseBatchReviewOutput(
      JSON.stringify({ reviewedFiles: ['src/a.ts'], findings: [] }),
      expected
    )
    expect(parsed.ok).toBe(false)
  })

  it('anchors nearby lines, drops hallucinated files/lines, and grades blocking severities', () => {
    const expected = new Map<string, ReadonlySet<number>>([['src/a.ts', new Set([10, 11])]])
    const payload = JSON.stringify({
      reviewedFiles: ['src/a.ts'],
      findings: [
        {
          path: 'src/a.ts',
          line: 12,
          severity: 'high',
          category: 'correctness',
          message: 'Null dereference when token is missing.'
        },
        {
          path: 'src/a.ts',
          line: 250,
          severity: 'critical',
          category: 'hallucinated',
          message: 'Out of hunk range.'
        },
        {
          path: 'src/ghost.ts',
          line: 1,
          severity: 'high',
          category: 'hallucinated',
          message: 'Not in batch.'
        }
      ]
    })
    const parsed = parseBatchReviewOutput(`\`\`\`json\n${payload}\n\`\`\``, expected)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.findings).toEqual([
        {
          path: 'src/a.ts',
          line: 11,
          severity: 'high',
          category: 'correctness',
          message: 'Null dereference when token is missing.'
        }
      ])
      expect(evaluateCodeReviewVerdict(parsed.findings)).toBe('needs_changes')
    }
    expect(
      evaluateCodeReviewVerdict([
        {
          path: 'src/a.ts',
          line: 11,
          severity: 'low',
          category: 'style',
          message: 'Minor nit.'
        }
      ])
    ).toBe('pass')
  })
})

describe('capReviewNits', () => {
  it('keeps every blocking finding but at most five nits so reviews cannot loop forever', () => {
    const nit = (line: number) => ({
      path: 'src/a.ts',
      line,
      severity: 'low' as const,
      category: 'style',
      message: `nit ${line}`
    })
    const blocking = { ...nit(99), severity: 'high' as const, message: 'real bug' }
    const capped = capReviewNits([nit(1), nit(2), blocking, nit(3), nit(4), nit(5), nit(6), nit(7)])
    expect(capped.findings.filter((item) => item.severity === 'low')).toHaveLength(5)
    expect(capped.findings).toContain(blocking)
    expect(capped.omittedNits).toBe(2)
  })
})

describe('selectHeterogeneousReviewModel', () => {
  it('picks a strong model from a different family than the implementing agent', () => {
    const models = [
      model('claude-opus-4-6', 'anthropic'),
      model('gpt-5-codex', 'openai'),
      model('gemini-2.5-flash', 'google')
    ]
    const forClaude = selectHeterogeneousReviewModel(models, 'claude', 'claude-sonnet-4-6')
    expect(forClaude).toEqual({
      modelId: 'gpt-5-codex',
      family: 'openai',
      heterogeneous: true
    })

    const forCodex = selectHeterogeneousReviewModel(models, 'codex', 'gpt-5-codex')
    expect(forCodex).toEqual({
      modelId: 'claude-opus-4-6',
      family: 'anthropic',
      heterogeneous: true
    })
  })
})

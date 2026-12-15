import { describe, expect, it } from 'vitest'
import { buildImpactReport } from './impact-report'
import { compareSnapshots, type ArchitectureSnapshot } from './snapshot-diff'

function snapshot(apiId: string, callerId: string): ArchitectureSnapshot {
  return {
    provider: 'scan',
    created: 1,
    truncated: false,
    graph: {
      version: 1,
      modules: [
        {
          id: apiId,
          label: 'API',
          description: 'Contract',
          paths: ['api'],
          source: { path: 'api/type.ts', line: 1 },
          checks: []
        },
        {
          id: callerId,
          label: 'Client',
          description: 'Client',
          paths: ['client'],
          source: { path: 'client/index.ts', line: 1 },
          checks: []
        }
      ],
      dependencies: [
        { from: callerId, to: apiId, label: 'uses', source: { path: 'client/index.ts', line: 5 } }
      ],
      references: [{ source: { path: 'client/index.ts', line: 5 }, target: 'api/type.ts' }]
    }
  }
}

describe('architecture history', () => {
  it('does not turn reassigned scan IDs or moved lines into relationship changes', () => {
    const before = snapshot('first', 'second')
    const after = snapshot('second', 'first')
    after.graph.references![0].source.line = 17
    after.graph.dependencies[0].source.line = 17
    const diff = compareSnapshots(before, after, '/mio')
    expect(diff.dependencies).toEqual({ added: [], removed: [] })
    expect(diff.references).toEqual({ added: [], removed: [] })
    expect(diff.modules).toEqual({ added: [], removed: [], changed: [] })
  })
  it('preserves deleted file callers from the baseline without leaking outside paths or raw Git metadata', () => {
    const before = snapshot('first', 'second')
    const after = snapshot('second', 'first')
    after.graph.modules.shift()
    after.graph.dependencies = []
    after.graph.references = []
    const files = [
      { path: 'api/type.ts', status: 'deleted', body: 'unexported' },
      { path: '../other/private.md' }
    ]
    const report = buildImpactReport({
      scope: { kind: 'working' },
      root: '/mio',
      baseline: before,
      snapshot: after,
      files,
      truncated: false
    })
    expect(report.comparison?.baselineOnly.map((mod) => mod.label)).toEqual(['API', 'Client'])
    expect(report.comparison?.baselineReferences).toEqual([
      { source: { path: 'client/index.ts', line: 5 }, target: 'api/type.ts' }
    ])
    expect(report.summary).toEqual({ files: 2, direct: 0, indirect: 0, unmapped: 2, overlaps: 0 })
    expect(JSON.stringify(report)).not.toMatch(/private\.md|unexported/)
  })
})

import { describe, expect, it } from 'vitest'
import { detectOwnedPathOverlaps, parseMergeTreeOutput } from './parallel-merge-preflight'

describe('parallel-merge-preflight', () => {
  it('detects exact and parent/child directory overlaps across distinct workers', () => {
    const overlaps = detectOwnedPathOverlaps([
      { workerId: 'worker-a', paths: ['src/auth/', 'src/ui/button.tsx'] },
      { workerId: 'worker-b', paths: ['./src/auth/token.ts', 'src/billing/invoice.ts'] },
      { workerId: 'worker-c', paths: ['src\\ui\\button.tsx'] }
    ])

    expect(overlaps).toEqual([
      {
        workerA: 'worker-a',
        workerB: 'worker-b',
        pathA: 'src/auth',
        pathB: 'src/auth/token.ts'
      },
      {
        workerA: 'worker-a',
        workerB: 'worker-c',
        pathA: 'src/ui/button.tsx',
        pathB: 'src/ui/button.tsx'
      }
    ])
  })

  it('parses clean and conflicted git merge-tree --write-tree --name-only outputs', () => {
    expect(parseMergeTreeOutput('4b825dc642cb6eb9a060e54bf8d69288fbee4904\n', 0)).toEqual({
      clean: true,
      conflictPaths: []
    })

    const conflictStdout = [
      'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
      'src/auth/session.ts',
      'src/shared/types.ts',
      '',
      'Auto-merging src/auth/session.ts',
      'CONFLICT (content): Merge conflict in src/auth/session.ts'
    ].join('\n')

    expect(parseMergeTreeOutput(conflictStdout, 1)).toEqual({
      clean: false,
      conflictPaths: ['src/auth/session.ts', 'src/shared/types.ts']
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { WslMoveCutoverPhase } from '../../../../shared/wsl-move/wsl-move-cutover'
import { wslMoveCutoverFixture } from '../../__fixtures__/wsl-mover/wsl-move-cutover-fixture'
import { wslMoveFenceFromCutovers, withWslDriveUncConversions } from './wsl-move-fence'

function fenceAt(phase: WslMoveCutoverPhase) {
  return wslMoveFenceFromCutovers([
    wslMoveCutoverFixture('move-1', phase, {}, { repoIds: ['repo-1'] })
  ])
}

describe('the WSL move fence state machine', () => {
  it('fences from source-fenced, hides from destination-committed, freezes sessions from quiesced', () => {
    for (const phase of ['prepared'] as const) {
      const fence = fenceAt(phase)
      expect(fence.fenced.repoIds.size).toBe(0)
      expect(fence.hidden.repoIds.size).toBe(0)
      expect(fence.sessionFrozen.repoIds.size).toBe(0)
    }
    for (const phase of [
      'source-fenced',
      'quiesced',
      'destination-staged',
      'blobs-transferred'
    ] as const) {
      expect(fenceAt(phase).fenced.repoIds.has('repo-1')).toBe(true)
      expect(fenceAt(phase).hidden.repoIds.has('repo-1')).toBe(false)
    }
    for (const phase of ['destination-committed', 'client-rewritten', 'retained'] as const) {
      const fence = fenceAt(phase)
      expect(fence.hidden.repoIds.has('repo-1')).toBe(true)
      expect(fence.fenced.repoIds.has('repo-1')).toBe(false)
      expect(fence.hostDistro.repoIds.get('repo-1')).toBe('Ubuntu')
    }
    // Sessions stay frozen past the commit so a slept state is never rewritten mid-move.
    for (const phase of [
      'quiesced',
      'destination-staged',
      'blobs-transferred',
      'destination-committed',
      'client-rewritten',
      'retained'
    ] as const) {
      expect(fenceAt(phase).sessionFrozen.repoIds.has('repo-1')).toBe(true)
    }
    expect(fenceAt('source-fenced').sessionFrozen.repoIds.has('repo-1')).toBe(false)
  })

  it('fences the moved folders for a spawn that names no workspace', () => {
    const fence = fenceAt('source-fenced')
    expect(fence.fencedRoots).toEqual([
      { distro: 'Ubuntu', roots: ['//wsl.localhost/ubuntu/home/dev/repo-1'] }
    ])
  })

  it('adds prepared drive conversions to the fence and their folders to the roots', () => {
    const fence = withWslDriveUncConversions(fenceAt('prepared'), [
      {
        phase: 'prepared',
        distro: 'Ubuntu',
        repoIds: ['repo-9'],
        folderWorkspaceIds: ['folder-1'],
        rootPaths: ['\\\\wsl$\\Ubuntu\\srv\\repo-9']
      },
      {
        phase: 'profile-rewritten',
        distro: 'Ubuntu',
        repoIds: ['repo-8'],
        folderWorkspaceIds: [],
        rootPaths: ['\\\\wsl$\\Ubuntu\\srv\\repo-8']
      }
    ])
    expect(fence.fenced.repoIds.has('repo-9')).toBe(true)
    expect(fence.fenced.folderWorkspaceIds.has('folder-1')).toBe(true)
    // A rewritten conversion no longer fences: the projects are ordinary again.
    expect(fence.fenced.repoIds.has('repo-8')).toBe(false)
    expect(fence.fencedRoots.at(-1)?.distro).toBe('Ubuntu')
    expect(fence.fencedRoots.at(-1)?.roots).toEqual(['//wsl.localhost/ubuntu/srv/repo-9'])
  })
})

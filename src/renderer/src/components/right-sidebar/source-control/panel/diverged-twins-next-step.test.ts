import { describe, expect, it } from 'vitest'
import { resolveDivergedTwinsNextStep } from './use-panel-model'
import { mioRebaseMarkerFromResult } from '../sync/mio-rebase-marker'
import type { GitUpstreamStatus } from '../../../../../../shared/git/status/git-status-types'

const twins: GitUpstreamStatus = {
  hasUpstream: true,
  upstreamName: 'origin/topic',
  ahead: 1,
  behind: 1,
  hasPatchIdCollision: true,
  pushesToUpstream: true,
  headOid: 'h1',
  upstreamOid: 'u1'
}
const base = {
  conflictOperation: 'unknown' as const,
  remoteStatus: twins,
  mioRebase: mioRebaseMarkerFromResult('topic', { integratedUpstreamOid: 'u1', headOid: 'h1' }),
  branchName: 'topic',
  pushTarget: undefined,
  statusHead: 'h1'
}

describe('resolveDivergedTwinsNextStep', () => {
  it('keeps Pull primary after Mio rebased when Push goes to another remote', () => {
    expect(resolveDivergedTwinsNextStep(base)).toBe('force_push')
    expect(
      resolveDivergedTwinsNextStep({
        ...base,
        remoteStatus: { ...twins, pushesToUpstream: undefined }
      })
    ).toBe('pull')
    expect(
      resolveDivergedTwinsNextStep({
        ...base,
        pushTarget: { remoteName: 'fork', branchName: 'topic' }
      })
    ).toBe('pull')
  })

  it('falls back to Pull once the observed tip moved off the rebase result', () => {
    expect(resolveDivergedTwinsNextStep({ ...base, statusHead: 'reset' })).toBe('pull')
    expect(resolveDivergedTwinsNextStep({ ...base, mioRebase: null })).toBe('pull')
    expect(
      resolveDivergedTwinsNextStep({ ...base, conflictOperation: 'rebase' as const })
    ).toBeUndefined()
    expect(
      resolveDivergedTwinsNextStep({
        ...base,
        remoteStatus: { ...twins, hasPatchIdCollision: false }
      })
    ).toBeUndefined()
  })
})

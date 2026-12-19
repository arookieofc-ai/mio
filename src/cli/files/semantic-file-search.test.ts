import { expect, it } from 'vitest'
import { localSemanticWorktreeSelector } from './semantic-file-search'

it('only admits a consistent local workspace identity before embedding file data', () => {
  const identity = {
    executionHostId: 'local',
    instanceId: 'checkout',
    key: 'wt2:local:checkout'
  } as const
  const local = { id: 'repo::/project', identity }
  expect(localSemanticWorktreeSelector(local)).toBe('identity:wt2:local:checkout')
  expect(() => localSemanticWorktreeSelector({ id: local.id })).toThrow()
  expect(() => localSemanticWorktreeSelector({ ...local, hostId: 'ssh:server' })).toThrow()
  expect(() =>
    localSemanticWorktreeSelector({ ...local, runtimeOwnerEnvironmentId: 'paired' })
  ).toThrow()
  expect(() =>
    localSemanticWorktreeSelector({ ...local, identity: { ...identity, key: 'wt2:local:other' } })
  ).toThrow()
  expect(() =>
    localSemanticWorktreeSelector({
      ...local,
      identity: { ...identity, executionHostId: 'ssh:server', key: 'wt2:ssh%3Aserver:checkout' }
    })
  ).toThrow()
})

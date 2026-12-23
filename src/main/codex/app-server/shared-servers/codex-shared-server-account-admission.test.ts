import { expect, it } from 'vitest'
import { chat, fakeCodex, launch } from './codex-shared-server-pool-fixture'
import { openSharedCodexChat } from './codex-shared-server-key'

it('lets a waiting chat retry a refused launch without reporting a process exit or crossing sign-ins', async () => {
  const { servers, pool } = fakeCodex()
  const owner = chat()
  const waiter = chat()
  const spec = { ...launch(), command: 'codex', accountGeneration: 'first' }
  const refusal = new Error('selection withdrawn')
  const first = openSharedCodexChat(
    pool,
    {
      ...spec,
      beforeSpawn: async () => {
        throw refusal
      }
    },
    owner.handlers,
    { sessionId: 'owner', skillRoots: [] },
    () => false
  )
  const joined = openSharedCodexChat(
    pool,
    spec,
    waiter.handlers,
    { sessionId: 'waiting', skillRoots: [] },
    () => false
  )
  await expect(first).rejects.toBe(refusal)
  const live = await joined
  expect(servers).toHaveLength(1)
  expect(owner.exits).toEqual([])
  expect(waiter.exits).toEqual([])
  const switched = await pool.open({ ...spec, accountGeneration: 'next' }, chat().handlers, {
    sessionId: 'new',
    skillRoots: []
  })
  expect(switched.pid).not.toBe(live.pid)
  await Promise.all([live.close(), switched.close()])
})

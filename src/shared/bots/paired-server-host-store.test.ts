import { expect, it } from 'vitest'
import type { PairedServerHostRead } from './paired-server-host-match'
import { createPairedServerHostStore } from './paired-server-host-store'

function response(installationId: string): { read: PairedServerHostRead } {
  return { read: { installationId, servers: [] } }
}

it('isolates cached and pending pairings when a connection is replaced or removed', async () => {
  const store = createPairedServerHostStore<string>()
  const old = { flightKey: 'old-client' }
  const current = { flightKey: 'new-client' }
  await store.request('desktop', async () => response('previous'), old)
  const delayed = Promise.withResolvers<{ read: PairedServerHostRead }>()
  const refreshing = store.request('desktop', () => delayed.promise, { ...old, fresh: true })
  const joined = store.request('desktop', async () => response('old-retry'), old)
  const connected = store.request('desktop', async () => response('current'), current)
  expect(store.getSnapshot().has('desktop')).toBe(false)
  await connected
  delayed.resolve(response('late'))
  await Promise.all([refreshing, joined])
  expect(store.getSnapshot().get('desktop')?.installationId).toBe('current')

  const refresh = store.request('desktop', async () => response('removed'), {
    ...current,
    fresh: true
  })
  const retry = store.request('desktop', async () => response('removed-retry'), current)
  store.deleteEntry('desktop')
  await Promise.all([refresh, retry])
  expect(store.getSnapshot().has('desktop')).toBe(false)
})

// A Relay offer with no direct route to advertise must not widen the listener for it (#36632, #53751).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MioRuntimeService } from '../../../mio-runtime'
import { MioRuntimeRpcServer } from '../runtime-rpc'
import { freezePairingDate, installPairingRelay } from './pairing-relay.test-fixture'
import { createOwnerPairingOffer } from './pairing-offer-requests'
import type * as PairingNetworkInterfaces from './network/pairing-network-interfaces'

// A machine with no usable interface (offline, or every address filtered): no direct candidate.
vi.mock('./network/pairing-network-interfaces', async (importOriginal) => ({
  ...(await importOriginal<typeof PairingNetworkInterfaces>()),
  getDefaultPairingAddress: async () => null
}))

describe('a Relay offer with no direct route', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('mints the Relay offer and keeps an unpinned server listening on loopback', async () => {
    freezePairingDate()
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-relay-offer-no-route-'))
    const server = new MioRuntimeRpcServer({
      runtime: new MioRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0
    })
    await server.start()
    installPairingRelay(server)
    const noRouteLookup = async (): Promise<null> => null
    try {
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
      const relayOffer = await createOwnerPairingOffer(
        server,
        { scope: 'mobile', relay: true },
        noRouteLookup
      )
      expect(relayOffer).toMatchObject({
        available: true,
        endpoint: null,
        connectionMode: 'automatic'
      })
      // Nothing was advertised, so nothing was exposed: still loopback only.
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
    } finally {
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})

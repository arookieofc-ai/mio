// A server pinned to loopback (SSH-managed miod) must pair phones through Relay without ever widening its bind (STA-2370).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MioRuntimeService } from '../../../mio-runtime'
import { MioRuntimeRpcServer } from '../runtime-rpc'
import { freezePairingDate, installPairingRelay } from './pairing-relay.test-fixture'
import { createOwnerPairingOffer } from './pairing-offer-requests'

describe('pairing a loopback-pinned server', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('mints a Relay-only mobile offer and keeps listening on loopback', async () => {
    freezePairingDate()
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-loopback-pinned-pairing-'))
    const server = new MioRuntimeRpcServer({
      runtime: new MioRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0,
      pinnedBindHost: '127.0.0.1'
    })
    await server.start()
    installPairingRelay(server)
    const noRouteLookup = async (): Promise<null> => null
    try {
      const relayOffer = await createOwnerPairingOffer(
        server,
        { scope: 'mobile', relay: true },
        noRouteLookup
      )
      // Automatic mode is returned only after the Relay invite was minted and bound.
      expect(relayOffer).toMatchObject({
        available: true,
        endpoint: null,
        connectionMode: 'automatic'
      })

      // Without Relay there is no direct route to advertise, so LAN-only refuses instead of widening.
      const lanOffer = await createOwnerPairingOffer(server, { scope: 'mobile' }, noRouteLookup)
      expect(lanOffer).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })

      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
    } finally {
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})

// A phone a desktop relays may mint its own pairing with the server; it must never widen the
// server's listener (STA-2370), and revoking the desktop must revoke that pairing too.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodePairingOffer } from '../../../../../shared/remote-runtime/pairing/pairing'
import { MioRuntimeService } from '../../../mio-runtime'
import { OrchestrationDb } from '../../../orchestration/db/orchestration-db'
import { MioRuntimeRpcServer } from '../runtime-rpc'
import { freezePairingDate, installPairingRelay } from './pairing-relay.test-fixture'
import { createDelegatedPhoneServerOffer } from './delegated-phone-server-offers'

describe('a relayed phone minting its own server pairing', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('pairs through Relay on a loopback server without widening it, chained to the desktop', async () => {
    freezePairingDate()
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-delegated-phone-offer-'))
    // Unpinned and loopback, as the desktop app's own server is until LAN pairing widens it.
    const db = new OrchestrationDb(':memory:')
    const runtime = new MioRuntimeService()
    runtime.setOrchestrationDb(db)
    const server = new MioRuntimeRpcServer({
      runtime,
      userDataPath,
      enableWebSocket: true,
      wsPort: 0
    })
    await server.start()
    installPairingRelay(server)
    const registry = server.getDeviceRegistry()!
    const desktop = registry.addDevice('desktop', 'runtime', 'this-computer')
    registry.updateLastSeen(desktop.deviceId)
    const [relayed] = registry.upsertDelegatedMobileDevices(desktop, [
      { phoneKey: 'phone', name: 'Pixel via Mac' }
    ])
    try {
      const lanOnly = await createDelegatedPhoneServerOffer(
        server,
        relayed!,
        { connectionMode: 'local-only' },
        async () => null
      )
      expect(lanOnly).toMatchObject({ available: false, reason: 'no_route' })

      const offer = await createDelegatedPhoneServerOffer(
        server,
        relayed!,
        { connectionMode: 'automatic' },
        async () => null
      )
      expect(offer).toMatchObject({ available: true, connectionMode: 'automatic' })
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')

      const pairedDeviceId = offer.available
        ? decodePairingOffer(offer.pairingUrl)?.pairedDeviceId
        : undefined
      const minted = registry.getDevice(pairedDeviceId ?? '')
      expect(minted).toMatchObject({
        name: 'Pixel via Mac',
        scope: 'mobile',
        pairingReach: 'this-computer',
        createdByDeviceId: relayed!.deviceId
      })

      expect(server.revokeRuntimeAccess(desktop.deviceId)).toBe(true)
      expect(registry.getDevice(minted!.deviceId)).toBeNull()

      // A request still in flight when its row was revoked leaves no offer the cascade can't reach.
      const late = await createDelegatedPhoneServerOffer(
        server,
        relayed!,
        { connectionMode: 'automatic' },
        async () => null
      )
      expect(late).toMatchObject({ available: false, reason: 'revoked' })
      expect(registry.listDevices().filter((device) => device.scope === 'mobile')).toEqual([])
    } finally {
      await server.stop()
      db.close()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})

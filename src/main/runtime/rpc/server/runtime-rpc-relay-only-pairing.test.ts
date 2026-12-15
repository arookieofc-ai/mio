import '../dispatch/testing/unused-default-rpc-methods.test-fixture'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import { sendRemoteRuntimeRequestOnSocket } from '../../../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { MioRuntimeService } from '../../mio-runtime'
import { STATUS_METHODS } from '../methods/host-management/status'
import { requestMobilePairingOffer } from './pairing/pairing-offer-requests'
import { MioRuntimeRpcServer } from './runtime-rpc'

const RELAY_HOST_ID = 'relayHostId00001'
const OWNER_IDENTITY_KEY = 'user\0profile\0org'
const NOW = 1_800_000_000_000
const INVITE_EXPIRES_AT = NOW + 60_000

function createRelayServer(userDataPath: string): MioRuntimeRpcServer {
  const server = new MioRuntimeRpcServer({
    methods: STATUS_METHODS,
    runtime: new MioRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0
  })
  server.setMobileRelayPairingProvider({
    createPairingRelay: async (relayDeviceId) => ({
      relay: {
        v: 1,
        directorUrl: 'https://director.example.com',
        cellUrl: 'https://cell.example.com',
        assignmentEpoch: 7,
        relayHostId: RELAY_HOST_ID,
        inviteToken: 'A'.repeat(43),
        inviteExpiresAt: INVITE_EXPIRES_AT,
        e2eeFraming: 2
      },
      binding: {
        relayHostId: RELAY_HOST_ID,
        relayDeviceId,
        ownerIdentityKey: OWNER_IDENTITY_KEY,
        inviteExpiresAt: INVITE_EXPIRES_AT
      }
    }),
    onDeviceRevokeQueued: vi.fn(),
    getEndpoints: vi.fn(),
    provisionRelay: vi.fn()
  })
  return server
}

describe('Relay pairing without a direct address', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the listener on loopback through pairing, authentication and relaunch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-runtime-rpc-'))
    onTestFinished(() => rmSync(userDataPath, { recursive: true, force: true }))
    const server = createRelayServer(userDataPath)
    await server.start()
    try {
      const offer = await requestMobilePairingOffer(server, {
        address: '192.168.1.24',
        localPath: false,
        offerTtlMs: 600_000
      })
      if (!offer.available) {
        throw new Error('Relay pairing unavailable')
      }
      expect(offer.endpoint).toBeNull()
      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
      const code = parsePairingCode(offer.pairingUrl)
      if (!code) {
        throw new Error('Invalid pairing code')
      }
      await expect(
        sendRemoteRuntimeRequestOnSocket(
          pairedRuntimeConnectionFromOffer(code),
          'status.get',
          { probe: true },
          5_000
        )
      ).resolves.toMatchObject({ ok: true })
      expect(server.getDeviceRegistry()?.getDevice(offer.deviceId)).toMatchObject({
        lastSeenAt: Date.now(),
        pairingReach: 'relay'
      })
    } finally {
      await server.stop()
    }

    const relaunched = createRelayServer(userDataPath)
    try {
      await relaunched.start()
      expect(new URL(relaunched.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
    } finally {
      await relaunched.stop()
    }
  })

  it('revokes a network-reach code across expiry policies while preserving LAN-only pairing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-runtime-rpc-'))
    onTestFinished(() => rmSync(userDataPath, { recursive: true, force: true }))
    const server = createRelayServer(userDataPath)
    await server.start()
    try {
      const withLocalPath = await server.createMobilePairingOffer({ address: '100.64.1.20' })
      // A reusable offer for the new TTL must not hide a different reach on an older offer.
      const expiringOffer = server.createPairingOffer({
        scope: 'mobile',
        reach: 'relay',
        offerTtlMs: 600_000
      })
      expect(expiringOffer.available).toBe(true)
      const relayOnly = await requestMobilePairingOffer(server, {
        localPath: false,
        offerTtlMs: 600_000
      })
      if (!withLocalPath.available || !relayOnly.available) {
        throw new Error('Relay pairing unavailable')
      }
      const previousCode = parsePairingCode(withLocalPath.pairingUrl)
      const currentCode = parsePairingCode(relayOnly.pairingUrl)
      if (!previousCode || !currentCode) {
        throw new Error('Invalid pairing code')
      }
      const registry = server.getDeviceRegistry()!
      expect(registry.validateToken(previousCode.deviceToken)?.deviceId ?? null).toBeNull()
      expect(registry.validateToken(currentCode.deviceToken)?.deviceId).toBe(relayOnly.deviceId)
      expect(
        server
          .getRelayRevokeOutbox()
          .pendingFor(OWNER_IDENTITY_KEY, RELAY_HOST_ID)
          .map((item) => item.relayDeviceId)
      ).toEqual([withLocalPath.deviceId])

      const lanOnly = await requestMobilePairingOffer(server, {
        address: '100.64.1.20',
        connectionMode: 'local-only',
        localPath: false
      })
      if (!lanOnly.available) {
        throw new Error('LAN pairing unavailable')
      }
      expect(lanOnly.connectionMode).toBe('local-only')
      expect(new URL(lanOnly.endpoint!).hostname).toBe('100.64.1.20')
    } finally {
      await server.stop()
    }
  })

  it("only revokes the delegated caller's stale invite on a reach change", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-runtime-rpc-'))
    onTestFinished(() => rmSync(userDataPath, { recursive: true, force: true }))
    const server = createRelayServer(userDataPath)
    await server.start()
    try {
      const registry = server.getDeviceRegistry()!
      const desktop = registry.addDevice('Desktop', 'runtime')
      registry.updateLastSeen(desktop.deviceId)
      const [phone] = registry.upsertDelegatedMobileDevices(desktop, [
        { phoneKey: 'phone', name: 'Phone' }
      ])
      const owner = await requestMobilePairingOffer(server, { localPath: false })
      const delegatedArgs = {
        createdByDeviceId: phone!.deviceId,
        exposure: 'as-bound'
      } as const
      const delegated = await server.createMobilePairingOffer({
        ...delegatedArgs,
        reach: 'network'
      })
      if (!owner.available || !delegated.available) {
        throw new Error('Relay pairing unavailable')
      }
      expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
      expect(registry.getDevice(delegated.deviceId)?.pairingReach).toBe('network')
      await expect(requestMobilePairingOffer(server, { localPath: false })).resolves.toMatchObject({
        available: true,
        deviceId: owner.deviceId
      })

      await expect(
        server.createMobilePairingOffer({
          ...delegatedArgs,
          reach: 'this-computer',
          offerTtlMs: 600_000
        })
      ).resolves.toMatchObject({ available: true })
      expect(registry.getDevice(delegated.deviceId)).toBeNull()
      expect(registry.getDevice(owner.deviceId)).not.toBeNull()
      expect(
        server
          .getRelayRevokeOutbox()
          .pendingFor(OWNER_IDENTITY_KEY, RELAY_HOST_ID)
          .map((item) => item.relayDeviceId)
      ).toEqual([delegated.deviceId])
    } finally {
      await server.stop()
    }
  })
})

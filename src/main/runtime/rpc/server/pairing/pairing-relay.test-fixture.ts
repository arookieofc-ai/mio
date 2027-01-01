import { vi } from 'vitest'
import type { MioRuntimeRpcServer } from '../runtime-rpc'

const RELAY_HOST_ID = 'relayHostId00001'
const NOW = 1_800_000_000_000
const INVITE_EXPIRES_AT = NOW + 60_000

export function freezePairingDate(): void {
  // Only Date: the offer schema checks invite expiry against now; server timers stay real.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
}

export function installPairingRelay(server: MioRuntimeRpcServer): void {
  server.setMobileRelayPairingProvider({
    createPairingRelay: async (relayDeviceId) => ({
      relay: {
        v: 1,
        directorUrl: 'https://director.example.com',
        cellUrl: 'https://cell.example.com',
        assignmentEpoch: 1,
        relayHostId: RELAY_HOST_ID,
        inviteToken: 'A'.repeat(43),
        e2eeFraming: 2,
        inviteExpiresAt: INVITE_EXPIRES_AT
      },
      binding: {
        relayHostId: RELAY_HOST_ID,
        relayDeviceId,
        ownerIdentityKey: 'owner',
        inviteExpiresAt: INVITE_EXPIRES_AT
      }
    }),
    onDeviceRevokeQueued: () => {},
    getEndpoints: async () => {
      throw new Error('unused')
    },
    provisionRelay: async () => {
      throw new Error('unused')
    }
  })
}

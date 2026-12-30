import * as z from 'zod'
import type { MioRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import type { MobileApi } from '../../../shared/desktop-api/api/mobile/mobile-api'
import type { RuntimeAccessGrant } from '../../../shared/remote-runtime/host-catalog/runtime-access-grants'
import { getPairingNetworkInterfaces } from '../../runtime/rpc/server/pairing/network/pairing-network-interfaces'
import {
  requestMobilePairingOffer,
  requestRuntimePairingOffer
} from '../../runtime/rpc/server/pairing/pairing-offer-requests'
import {
  MOBILE_PAIRING_OFFER_TTL_MS,
  RUNTIME_PAIRING_OFFER_TTL_MS
} from '../../runtime/rpc/server/pairing/pairing-offer-expiry'
import { encodeMobilePairingQr } from '../../runtime/rpc/server/pairing/mobile-pairing-qr'
import {
  isExpiredPairingOffer,
  isPairedMobileDevice,
  type DeviceEntry
} from '../../runtime/rpc/server/pairing/device-entry'
import { usesLegacyE2EE } from '../../runtime/rpc/server/pairing/device-sighting'
import {
  getWebSocketPort,
  inspectWindowsMobileFirewall,
  repairWindowsMobileFirewall
} from '../../runtime/rpc/server/pairing/network/windows-mobile-firewall'
import { PAIRING_ENDPOINT_MAX_CHARACTERS } from '../../../shared/remote-runtime/pairing/mobile-pairing-protocol-limits'

import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { MioAccountService } from '../../mio-profiles/mio-account-service'
import type { MiodRelay } from '../miod-relay'
import {
  accountActions,
  handleDesktopAccountAction,
  forwardDesktopAccountEvents,
  type DesktopAccountEvent
} from './miod-desktop-account'

export type DesktopMobilePairingOptions = {
  getLocalDesktopDeviceId?: () => string | null
  account?: MioAccountService
  relay?: MiodRelay
}

const requestSchema = lazyZodSchema(() => {
  const address = z.string().min(1).max(PAIRING_ENDPOINT_MAX_CHARACTERS).optional()
  return z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('relay-status') }),
    z.strictObject({ action: z.enum(accountActions) }),
    z.strictObject({ action: z.literal('interfaces') }),
    z.strictObject({
      action: z.literal('pair'),
      address,
      connectionMode: z.enum(['local-only', 'automatic']).optional(),
      /** Relay only: false advertises no direct address, so the listener stays on loopback. */
      localPath: z.boolean().optional(),
      rotate: z.boolean().optional()
    }),
    z.strictObject({
      action: z.literal('runtime-pair'),
      address: z.string().max(PAIRING_ENDPOINT_MAX_CHARACTERS).optional(),
      rotate: z.boolean().optional(),
      reach: z.enum(['this-computer', 'network']).optional(),
      bidirectional: z.boolean().optional()
    }),
    z.strictObject({ action: z.literal('devices') }),
    z.strictObject({ action: z.literal('revoke'), deviceId: z.string().min(1).max(128) }),
    z.strictObject({ action: z.literal('runtime-grants') }),
    z.strictObject({ action: z.literal('revoke-runtime'), deviceId: z.string().min(1).max(128) }),
    z.strictObject({ action: z.literal('status') }),
    z.strictObject({ action: z.literal('firewall-status'), address }),
    z.strictObject({ action: z.literal('firewall-repair') })
  ])
})

type Request = z.infer<typeof requestSchema>

function isLocalDesktopSession(
  device: Pick<DeviceEntry, 'deviceId' | 'forkedFrom'>,
  localDesktopDeviceId: string | null
): boolean {
  return (
    localDesktopDeviceId !== null &&
    (device.deviceId === localDesktopDeviceId || device.forkedFrom === localDesktopDeviceId)
  )
}

async function createMobileQr(
  rpc: MioRuntimeRpcServer,
  request: Extract<Request, { action: 'pair' }>
): ReturnType<MobileApi['getPairingQR']> {
  const offer = await requestMobilePairingOffer(rpc, {
    address: request.address,
    connectionMode: request.connectionMode ?? 'local-only',
    localPath: request.localPath,
    rotate: request.rotate,
    offerTtlMs: MOBILE_PAIRING_OFFER_TTL_MS
  })
  if (!offer.available) {
    return offer
  }
  const qr = await encodeMobilePairingQr(offer.pairingUrl)
  return {
    available: true,
    pairingUrl: offer.pairingUrl,
    qrDataUrl: qr.ok ? qr.qrDataUrl : null,
    qrSize: qr.ok ? qr.qrSize : null,
    ...(!qr.ok ? { qrError: qr.reason } : {}),
    deviceId: offer.deviceId,
    endpoint: offer.endpoint,
    connectionMode: offer.connectionMode,
    expiresAt: offer.offerExpiresAt
  }
}

async function createRuntimePairingUrl(
  rpc: MioRuntimeRpcServer,
  request: Extract<Request, { action: 'runtime-pair' }>
): ReturnType<MobileApi['getRuntimePairingUrl']> {
  const offer = await requestRuntimePairingOffer(rpc, {
    address: request.address?.trim() || undefined,
    rotate: request.rotate,
    reach: request.reach,
    bidirectional: request.bidirectional,
    offerTtlMs: RUNTIME_PAIRING_OFFER_TTL_MS
  })
  if (!offer.available) {
    return offer.reason === 'network_exposure_failed'
      ? { available: false, reason: offer.reason, guidance: offer.guidance }
      : { available: false, ...(offer.guidance ? { guidance: offer.guidance } : {}) }
  }
  return {
    available: true,
    pairingUrl: offer.pairingUrl,
    webClientUrl: offer.webClientUrl,
    endpoint: offer.endpoint,
    deviceId: offer.deviceId,
    expiresAt: offer.offerExpiresAt
  }
}

function listRuntimeAccessGrants(
  rpc: MioRuntimeRpcServer,
  localDesktopDeviceId: string | null
): { grants: RuntimeAccessGrant[] } {
  const registry = rpc.getDeviceRegistry()
  if (!registry) {
    return { grants: [] }
  }
  const now = Date.now()
  return {
    grants: registry
      .listDevices({ fresh: true })
      .filter(
        (device) =>
          device.scope === 'runtime' &&
          device.parentDeviceId === undefined &&
          !isLocalDesktopSession(device, localDesktopDeviceId) &&
          !isExpiredPairingOffer(device, now)
      )
      .sort((a, b) => b.pairedAt - a.pairedAt)
      .map((device) => ({
        deviceId: device.deviceId,
        name: device.name,
        createdAt: device.pairedAt,
        lastSeenAt: device.lastSeenAt > 0 ? device.lastSeenAt : null,
        usesLegacyEncryption: usesLegacyE2EE(device)
      }))
  }
}

function revokeRuntimeAccess(
  rpc: MioRuntimeRpcServer,
  deviceId: string,
  localDesktopDeviceId: string | null
): { revoked: boolean } {
  if (localDesktopDeviceId !== null) {
    if (deviceId === localDesktopDeviceId) {
      return { revoked: false }
    }
    const target = rpc.getDeviceRegistry()?.getDevice(deviceId)
    if (target && isLocalDesktopSession(target, localDesktopDeviceId)) {
      return { revoked: false }
    }
  }
  return { revoked: rpc.revokeRuntimeAccess(deviceId) }
}

async function handleRequest(
  rpc: MioRuntimeRpcServer,
  request: Request,
  options: DesktopMobilePairingOptions
): Promise<unknown> {
  const localDesktopDeviceId = options.getLocalDesktopDeviceId?.() ?? null
  const firewallEnvironment = {
    platform: process.platform,
    isPackaged: process.env.MIO_TAURI_PACKAGED === '1',
    executablePath: process.execPath,
    systemRoot: process.env.SystemRoot
  }
  switch (request.action) {
    case 'relay-status':
      return options.relay?.status() ?? { status: 'offline' }
    case 'interfaces':
      return { interfaces: await getPairingNetworkInterfaces(rpc.getNetworkExposureBindHost()) }
    case 'pair':
      return createMobileQr(rpc, request)
    case 'runtime-pair':
      return createRuntimePairingUrl(rpc, request)
    case 'devices':
      return {
        devices: (rpc.getDeviceRegistry()?.listDevices() ?? [])
          .filter((device) => isPairedMobileDevice(device) && device.parentDeviceId === undefined)
          .map((device) => ({
            deviceId: device.deviceId,
            name: device.name,
            pairedAt: device.pairedAt,
            lastSeenAt: device.lastSeenAt,
            usesLegacyEncryption: usesLegacyE2EE(device)
          }))
      }
    case 'revoke':
      return { revoked: await rpc.revokeMobileDevice(request.deviceId) }
    case 'runtime-grants':
      return listRuntimeAccessGrants(rpc, localDesktopDeviceId)
    case 'revoke-runtime':
      return revokeRuntimeAccess(rpc, request.deviceId, localDesktopDeviceId)
    case 'status': {
      const endpoint = rpc.getWebSocketEndpoint()
      return { ready: endpoint !== null, endpoint }
    }
    case 'firewall-status':
      return inspectWindowsMobileFirewall(
        getWebSocketPort(rpc.getWebSocketEndpoint()),
        request.address,
        firewallEnvironment
      )
    case 'firewall-repair':
      return repairWindowsMobileFirewall(
        getWebSocketPort(rpc.getWebSocketEndpoint()),
        firewallEnvironment
      )
    case 'profile-list':
    case 'auth-status':
    case 'auth-connect':
    case 'auth-progress':
    case 'auth-cancel':
    case 'auth-refresh':
    case 'auth-sign-out':
      return handleDesktopAccountAction(request.action, options.account)
  }
}

type PairingPipeFrame =
  | DesktopAccountEvent
  | { type: 'mio_desktop_mobile_devices_changed' }
  | { type: 'mio_desktop_pairing_reply'; id: number; ok: false }
  | { type: 'mio_desktop_pairing_reply'; id: number; ok: true; value: unknown }

/** Dispatch one desktop launcher pairing request (used over IPC in production and directly in tests). */
export async function handleDesktopMobilePairingRequest(
  rpc: MioRuntimeRpcServer,
  rawRequest: unknown,
  options: DesktopMobilePairingOptions = {}
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const request = requestSchema.safeParse(rawRequest)
  if (!request.success) {
    return { ok: false }
  }
  try {
    const value = await handleRequest(rpc, request.data, options)
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}

/** Pairing administration stays on the inherited desktop launcher pipe. */
export function installMiodDesktopMobilePairing(
  rpc: MioRuntimeRpcServer,
  options: DesktopMobilePairingOptions = {}
): () => void {
  const send = (frame: PairingPipeFrame): void => {
    if (process.connected) {
      process.send?.(frame, () => {})
    }
  }
  const receive = (message: unknown): void => {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      message.type !== 'mio_desktop_pairing_request' ||
      !('id' in message) ||
      typeof message.id !== 'number' ||
      !Number.isSafeInteger(message.id) ||
      !('request' in message)
    ) {
      return
    }
    const reply = { type: 'mio_desktop_pairing_reply' as const, id: message.id }
    void handleDesktopMobilePairingRequest(rpc, message.request, options).then((result) =>
      send(result.ok ? { ...reply, ok: true, value: result.value } : { ...reply, ok: false })
    )
  }
  process.on('message', receive)
  const stopAccountEvents = forwardDesktopAccountEvents(options.relay, send)
  rpc.setOnPairedDevicesChanged(() => send({ type: 'mio_desktop_mobile_devices_changed' }))
  return () => {
    process.off('message', receive)
    stopAccountEvents()
    rpc.setOnPairedDevicesChanged(null)
  }
}

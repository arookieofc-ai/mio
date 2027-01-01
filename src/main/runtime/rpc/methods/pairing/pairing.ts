import { deviceSelfMethod, pairingAdminMethod, workspaceMethod } from '../method-by-permission'
import {
  DECLARE_MIO_ACCOUNT_METHOD,
  DeclareMioAccountParamsSchema
} from '../../../../../shared/remote-runtime/pairing/paired-desktop-account-contract'
import {
  pairedCreatorInstanceOfTerminal,
  pairedCreatorOfTerminal
} from '../../server/pairing/paired-terminal-creators'
import {
  DELEGATED_MOBILE_DEVICE_SYNC_METHOD,
  DelegatedMobileDeviceSyncParamsSchema
} from '../../../../../shared/remote-runtime/pairing/delegated-mobile-device-contract'
import {
  DELEGATED_PHONE_SERVER_OFFER_METHOD,
  DelegatedPhoneServerOfferParamsSchema
} from '../../../../../shared/remote-runtime/pairing/delegated-phone-server-offer-contract'
import {
  MIOD_DECLARE_CLIENT_METHOD,
  MIOD_PEER_DESKTOPS_METHOD,
  MiodDeclareClientParamsSchema,
  MiodPeerDesktopsParamsSchema
} from '../../../../../shared/remote-runtime/miod-lifecycle/miod-peer-desktops-contract'
import { RegisterDeviceKeyParamsSchema } from '../../../../../shared/remote-runtime/pairing/device-key-registration-contract'
import { REGISTER_DEVICE_KEY_METHOD } from '../../../../../shared/remote-runtime/pairing/device-key-capability'
import { EXCHANGE_PAIRING_TICKET_METHOD } from '../../../../../shared/remote-runtime/pairing/ticket-exchange-capability'
import { ExchangePairingTicketParamsSchema } from '../../../../../shared/remote-runtime/pairing/ticket-exchange-contract'
import {
  PairingGetEndpointsParamsSchema,
  PairingProvisionRelayParamsSchema
} from '../../../../../shared/remote-runtime/relay/mobile-relay-credential-contract'
import {
  PAIRING_GET_DIRECT_ENDPOINTS_METHOD,
  PairingGetDirectEndpointsParamsSchema
} from '../../../../../shared/remote-runtime/pairing/pairing-direct-endpoints-contract'
import {
  PAIRING_CREATE_OFFER_METHOD,
  PairingCreateOfferParamsSchema
} from '../../../../../shared/remote-runtime/pairing/pairing-create-offer-contract'

export const PAIRING_METHODS = [
  // Only this host's owner CLI gets the context; paired clients and phones never hold pairing-admin.
  pairingAdminMethod(
    PAIRING_CREATE_OFFER_METHOD,
    PairingCreateOfferParamsSchema,
    async (params, ctx) => {
      if (!ctx.pairingOffers) {
        throw new Error('pairing_context_unavailable')
      }
      const { callerTerminalHandle, ...offer } = params
      return await ctx.pairingOffers.create(
        offer,
        pairedCreatorOfTerminal(callerTerminalHandle),
        pairedCreatorInstanceOfTerminal(callerTerminalHandle)
      )
    }
  ),
  pairingAdminMethod(
    'pairing.getEndpoints',
    PairingGetEndpointsParamsSchema,
    async (params, ctx) => {
      if (!ctx.pairing) {
        throw new Error('pairing_context_unavailable')
      }
      return await ctx.pairing.getEndpoints(params)
    }
  ),
  pairingAdminMethod(
    PAIRING_GET_DIRECT_ENDPOINTS_METHOD,
    PairingGetDirectEndpointsParamsSchema,
    async (_params, ctx) => {
      if (!ctx.pairingDirectEndpoints) {
        throw new Error('pairing_context_unavailable')
      }
      return { v: 1, endpoints: await ctx.pairingDirectEndpoints() }
    }
  ),
  pairingAdminMethod(
    'pairing.provisionRelay',
    PairingProvisionRelayParamsSchema,
    async (params, ctx) => {
      if (!ctx.pairing) {
        throw new Error('pairing_context_unavailable')
      }
      return await ctx.pairing.provisionRelay(params)
    }
  ),
  deviceSelfMethod(REGISTER_DEVICE_KEY_METHOD, RegisterDeviceKeyParamsSchema, (params, ctx) => {
    if (!ctx.deviceSelf) {
      throw new Error('device_key_registration_unavailable')
    }
    return ctx.deviceSelf.registerDeviceKey(params)
  }),
  deviceSelfMethod(DECLARE_MIO_ACCOUNT_METHOD, DeclareMioAccountParamsSchema, (params, ctx) => {
    ctx.deviceSelf?.declareMioAccount(params.account, params.clientInstanceId)
    return {}
  }),
  deviceSelfMethod(
    EXCHANGE_PAIRING_TICKET_METHOD,
    ExchangePairingTicketParamsSchema,
    (params, ctx) => {
      if (!ctx.deviceSelf) {
        throw new Error('pairing_ticket_exchange_unavailable')
      }
      return ctx.deviceSelf.exchangePairingTicket(params)
    }
  ),
  // Paired desktops lack pairing-admin; they learn only other desktops' names, never credentials.
  workspaceMethod(MIOD_PEER_DESKTOPS_METHOD, MiodPeerDesktopsParamsSchema, (params, ctx) => {
    if (!ctx.peerDesktops) {
      throw new Error('runtime_device_required')
    }
    return ctx.peerDesktops.list(params.clientInstanceId)
  }),
  workspaceMethod(MIOD_DECLARE_CLIENT_METHOD, MiodDeclareClientParamsSchema, (params, ctx) => {
    if (!ctx.peerDesktops) {
      throw new Error('runtime_device_required')
    }
    ctx.peerDesktops.declare(params.clientInstanceId)
    return {}
  }),
  // Paired desktops lack pairing-admin but must manage their children within rpc-caller-scope.
  workspaceMethod(
    DELEGATED_MOBILE_DEVICE_SYNC_METHOD,
    DelegatedMobileDeviceSyncParamsSchema,
    (params, ctx) => {
      if (!ctx.delegatedMobileDevices) {
        throw new Error('runtime_device_required')
      }
      return ctx.delegatedMobileDevices.sync(params.phones, params.clientInstanceId)
    }
  ),
  // A relayed phone can already run terminals here; this grants nothing new, and never pairing-admin.
  workspaceMethod(
    DELEGATED_PHONE_SERVER_OFFER_METHOD,
    DelegatedPhoneServerOfferParamsSchema,
    async (params, ctx) => {
      if (!ctx.delegatedPhoneServerOffers) {
        throw new Error('delegated_phone_required')
      }
      return await ctx.delegatedPhoneServerOffers.create(params)
    }
  )
]

import {
  PEER_REGISTER_REVERSE_METHOD,
  PEER_UNREGISTER_REVERSE_METHOD,
  PeerRegisterReverseParamsSchema,
  PeerUnregisterReverseParamsSchema,
  type PeerRegisterReverseResult
} from '../../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { upsertReversePeerEnvironment } from '../../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { clearRuntimeEnvironmentManualDisconnect } from '../../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { defineMethod } from '../../core'
import { reversePeerConnectionRegistry } from '../../full-duplex/reverse-peer-registry'

export const PEER_REVERSE_RPC_METHODS = [
  defineMethod({
    name: PEER_REGISTER_REVERSE_METHOD,
    // Paired runtime peers call this over their authenticated socket; server enforces grant consent.
    permission: 'workspace',
    params: PeerRegisterReverseParamsSchema,
    handler: async (params, ctx): Promise<PeerRegisterReverseResult> => {
      const peer = ctx.reversePeer
      if (!peer) {
        return {
          accepted: false,
          reason: 'Reverse peer registration requires an authenticated runtime connection.'
        }
      }
      if (!peer.bidirectional) {
        return {
          accepted: false,
          reason: 'This pairing link does not allow bidirectional peer access.'
        }
      }
      const environment = await upsertReversePeerEnvironment(peer.userDataPath, {
        deviceId: peer.deviceId,
        clientInstanceId: params.clientInstanceId,
        machineName: params.machineName,
        runtimeId: params.runtimeId,
        peerPublicKeyB64: params.peerPublicKeyB64
      })
      clearRuntimeEnvironmentManualDisconnect(environment.id)
      reversePeerConnectionRegistry.register(
        {
          environmentId: environment.id,
          deviceId: peer.deviceId,
          clientInstanceId: params.clientInstanceId,
          machineName: params.machineName,
          runtimeId: params.runtimeId,
          peerPublicKeyB64: params.peerPublicKeyB64,
          capabilities: params.capabilities ?? []
        },
        peer.socket,
        peer.userDataPath
      )
      return {
        accepted: true,
        environmentId: environment.id
      }
    }
  }),
  defineMethod({
    name: PEER_UNREGISTER_REVERSE_METHOD,
    permission: 'workspace',
    params: PeerUnregisterReverseParamsSchema,
    handler: (_params, ctx): { unregistered: boolean } => {
      if (!ctx.connectionId) {
        return { unregistered: false }
      }
      return {
        unregistered: reversePeerConnectionRegistry.unregisterConnection(
          ctx.connectionId,
          'Peer computer disabled reverse access.'
        )
      }
    }
  })
] as const

import {
  redactRuntimeEnvironment,
  type KnownRuntimeEnvironment
} from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  addOrUpdateEnvironmentFromPairingCode,
  replaceEnvironmentPairing,
  resolveEnvironment,
  setEnvironmentAllowReversePeer
} from '../../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { RuntimeEnvironmentStoreError } from '../../../../../shared/remote-runtime/host-store/runtime-environment-store-records'
import { parseHostAccessLink } from '../../../../../shared/remote-runtime/pairing/remote-pairing-address'
import { pairedRuntimeConnectionFromOffer } from '../../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import {
  verifyRemotePairingRuntimeStatus,
  type RemotePairingFailure,
  type VerifyAndAddRuntimeEnvironmentResult
} from '../../../../../shared/remote-runtime/pairing/remote-pairing-verification'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { RemoteRuntimeClientError } from '../../../../../shared/remote-runtime/remote-runtime-client-error'
import { sendRemoteRuntimeRequestOnSocket } from '../../../../../shared/remote-runtime/requests/remote-runtime-request-socket'
import type { RuntimeStatus } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  closeRemoteRuntimeRequestConnection,
  syncReversePeerAccessState,
  withRuntimeEnvironmentStatusOwner
} from '../../../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { clearRuntimeEnvironmentManualDisconnect } from '../../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import {
  RUNTIME_IDENTITY_MISMATCH_MESSAGE,
  verifyRuntimePairingIdentity
} from '../../../hosts/identity/runtime-environment-identity-verification'

const PAIRING_PROBE_TIMEOUT_MS = 15_000

function mapProbeError(error: unknown, displayEndpoint: string): RemotePairingFailure {
  if (error instanceof RemoteRuntimeClientError) {
    if (error.pairingStage === 'host-identity' || error.code === 'host_identity_mismatch') {
      return {
        ok: false,
        kind: 'host-identity-mismatch',
        message: error.message
      }
    }
    if (error.pairingStage === 'access-grant' || error.code === 'unauthorized') {
      return {
        ok: false,
        kind: 'access-link-invalid',
        message: error.message
      }
    }
  }
  if (error instanceof Error && error.message.startsWith('Invalid public key')) {
    return {
      ok: false,
      kind: 'access-link-invalid',
      message: 'This access link contains invalid connection details.'
    }
  }
  return {
    ok: false,
    kind: 'host-unreachable',
    message: `Cannot reach Mio at ${displayEndpoint}.`
  }
}

function mapStoreSaveError(error: unknown): RemotePairingFailure {
  if (error instanceof RuntimeEnvironmentStoreError) {
    return {
      ok: false,
      kind: error.code === 'invalid_argument' ? 'access-link-invalid' : 'environment-save-failed',
      message: error.message,
      ...(error.pairingFailure ? error.pairingFailure : {})
    }
  }
  return {
    ok: false,
    kind: 'environment-save-failed',
    message:
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : 'Mio verified the host but could not save it.'
  }
}

async function primeVerifiedEnvironment(
  userDataPath: string,
  environment: KnownRuntimeEnvironment,
  runtimeStatus: RuntimeStatus
): Promise<void> {
  clearRuntimeEnvironmentManualDisconnect(environment.id)
  closeRemoteRuntimeRequestConnection(environment.id)
  await withRuntimeEnvironmentStatusOwner(userDataPath, environment.id, (_resolved, owner) => {
    owner.acceptVerified({
      id: 'status.get',
      ok: true,
      result: runtimeStatus,
      _meta: { runtimeId: runtimeStatus.runtimeId }
    })
  })
}

export async function verifyAndAddRuntimeEnvironment(
  userDataPath: string,
  args: { name: string; pairingCode: string; allowLoopback?: boolean; allowReversePeer?: boolean }
): Promise<VerifyAndAddRuntimeEnvironmentResult> {
  const parsed = parseHostAccessLink(args.pairingCode)
  if (!parsed.ok) {
    return {
      ok: false,
      kind: 'access-link-invalid',
      message: parsed.message
    }
  }
  if (parsed.value.endpointKind === 'loopback' && args.allowLoopback !== true) {
    return {
      ok: false,
      kind: 'host-unreachable',
      message: 'This access link points back to this device.'
    }
  }
  let runtimeStatus: RuntimeStatus
  try {
    const response = await sendRemoteRuntimeRequestOnSocket<RuntimeStatus>(
      pairedRuntimeConnectionFromOffer(parsed.value.pairing),
      'status.get',
      undefined,
      PAIRING_PROBE_TIMEOUT_MS,
      undefined,
      undefined,
      undefined,
      ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
    )
    if (!response.ok) {
      return {
        ok: false,
        kind: 'connection-interrupted',
        message: response.error.message
      }
    }
    const statusVerification = verifyRemotePairingRuntimeStatus(response.result)
    if (!statusVerification.ok) {
      return statusVerification
    }
    runtimeStatus = statusVerification.runtimeStatus
  } catch (error) {
    return mapProbeError(error, parsed.value.displayEndpoint)
  }

  const usesSshTunnel = parsed.value.endpointKind === 'loopback' && args.allowLoopback === true
  let outcome: Awaited<ReturnType<typeof addOrUpdateEnvironmentFromPairingCode>>
  try {
    outcome = await addOrUpdateEnvironmentFromPairingCode(userDataPath, {
      name: args.name,
      pairingCode: args.pairingCode,
      runtimeId: runtimeStatus.runtimeId,
      ...(usesSshTunnel ? { connectionDependency: 'ssh-tunnel' as const } : {})
    })
  } catch (error) {
    return mapStoreSaveError(error)
  }

  let savedEnvironment = outcome.environment
  const enableReversePeer =
    args.allowReversePeer === true && parsed.value.pairing.bidirectional === true
  if (enableReversePeer || outcome.environment.allowReversePeer) {
    try {
      savedEnvironment = await setEnvironmentAllowReversePeer(
        userDataPath,
        outcome.environment.id,
        enableReversePeer
      )
    } catch (error) {
      return mapStoreSaveError(error)
    }
  }

  await primeVerifiedEnvironment(userDataPath, savedEnvironment, runtimeStatus)
  if (enableReversePeer) {
    void syncReversePeerAccessState(userDataPath, savedEnvironment.id, true)
  }
  return {
    ok: true,
    environment: redactRuntimeEnvironment(savedEnvironment),
    runtimeStatus,
    ...(outcome.updatedExisting ? { updatedExisting: true as const } : {})
  }
}

export async function repairRuntimeEnvironmentPairing(
  userDataPath: string,
  args: { selector: string; pairingCode: string }
): Promise<VerifyAndAddRuntimeEnvironmentResult> {
  const existing = await resolveEnvironment(userDataPath, args.selector)
  const parsed = parseHostAccessLink(args.pairingCode)
  if (!parsed.ok) {
    return {
      ok: false,
      kind: 'access-link-invalid',
      message: parsed.message
    }
  }
  let runtimeStatus: RuntimeStatus
  try {
    const verified = await verifyRuntimePairingIdentity(
      pairedRuntimeConnectionFromOffer(parsed.value.pairing),
      existing
    )
    runtimeStatus = verified.runtimeStatus
  } catch (error) {
    if (error instanceof Error && error.message === RUNTIME_IDENTITY_MISMATCH_MESSAGE) {
      return {
        ok: false,
        kind: 'different-server',
        message: error.message
      }
    }
    return mapProbeError(error, parsed.value.displayEndpoint)
  }

  let updated: KnownRuntimeEnvironment
  try {
    updated = await replaceEnvironmentPairing(userDataPath, existing.id, parsed.value.pairing, {
      now: Date.now(),
      runtimeId: runtimeStatus.runtimeId,
      ...(existing.connectionDependency
        ? { connectionDependency: existing.connectionDependency }
        : {})
    })
  } catch (error) {
    return mapStoreSaveError(error)
  }

  await primeVerifiedEnvironment(userDataPath, updated, runtimeStatus)
  return {
    ok: true,
    environment: redactRuntimeEnvironment(updated),
    runtimeStatus,
    updatedExisting: true
  }
}

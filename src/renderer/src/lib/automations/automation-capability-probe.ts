import { trimBoundedCollection } from '../../../../shared/collections/bounded-collection'
import type {
  AutomationCreateInput,
  AutomationUpdateInput
} from '../../../../shared/automations/automation-definition'
import {
  AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY,
  AUTOMATION_SURFACE_RUNTIME_CAPABILITY,
  AUTOMATION_EXTRA_AGENT_ARGS_RUNTIME_CAPABILITY
} from '../../../../shared/automations/automation-runtime-capabilities'
import { getRuntimeEnvironmentStatus } from '@/runtime/rpc/compatibility/runtime-compatibility-probe'
import type { AutomationAuthorityRef } from '../../../../shared/automations/ownership/automation-owner-ref'
import type { RuntimeCapability } from '../../../../shared/remote-runtime/protocol/protocol-version'
import {
  EXTRA_AGENT_ARGS_HOST_UPDATE_REQUIRED,
  hasExtraAgentArgs
} from '../../../../shared/agent-launch/startup/automation-extra-agent-args'
import { translate } from '@/i18n/i18n'

const REQUEST_TIMEOUT_MS = 15_000
const AUTHORITY_CAPABILITY_CONFIRMATION_TTL_MS = 60_000
const AUTHORITY_CAPABILITY_CONFIRMATION_MAX = 32

export class AutomationHostScopeUnsupportedError extends Error {
  readonly code = 'unsupported_host_scope'

  constructor(message: string) {
    super(message)
    this.name = 'AutomationHostScopeUnsupportedError'
  }
}

const confirmedAuthorityCapabilities = new Map<
  string,
  { capabilities: Set<string>; confirmedAt: number }
>()
const inFlightCapabilityProbes = new Map<string, Promise<{ capabilities?: string[] }>>()

function capabilityProbeKey(authority: AutomationAuthorityRef & { kind: 'runtime' }): string {
  return `${authority.environmentId}:${authority.pairingRevision}`
}

function rememberAuthorityCapabilities(
  key: string,
  capabilities: Set<string>,
  confirmedAt: number
): void {
  confirmedAuthorityCapabilities.delete(key)
  confirmedAuthorityCapabilities.set(key, { capabilities, confirmedAt })
  trimBoundedCollection(confirmedAuthorityCapabilities, AUTHORITY_CAPABILITY_CONFIRMATION_MAX)
}

function startCapabilityProbe(
  authority: AutomationAuthorityRef & { kind: 'runtime' }
): Promise<{ capabilities?: string[] }> {
  return getRuntimeEnvironmentStatus(authority.environmentId, REQUEST_TIMEOUT_MS)
}

function sharedCapabilityProbe(
  authority: AutomationAuthorityRef & { kind: 'runtime' },
  key: string
): Promise<{ capabilities?: string[] }> {
  const existing = inFlightCapabilityProbes.get(key)
  if (existing) {
    return existing
  }
  const started = startCapabilityProbe(authority)
  inFlightCapabilityProbes.set(key, started)
  void started
    .catch(() => undefined)
    .finally(() => {
      if (inFlightCapabilityProbes.get(key) === started) {
        inFlightCapabilityProbes.delete(key)
      }
    })
  return started
}

async function assertAuthorityCapability(
  authority: AutomationAuthorityRef,
  capability: RuntimeCapability,
  message: string
): Promise<void> {
  if (authority.kind !== 'runtime') {
    return
  }
  const key = capabilityProbeKey(authority)
  const confirmation = confirmedAuthorityCapabilities.get(key)
  if (
    confirmation &&
    Date.now() - confirmation.confirmedAt >= AUTHORITY_CAPABILITY_CONFIRMATION_TTL_MS
  ) {
    confirmedAuthorityCapabilities.delete(key)
  } else if (confirmation?.capabilities.has(capability)) {
    return
  }
  const status = await sharedCapabilityProbe(authority, key)
  if (status.capabilities?.length) {
    rememberAuthorityCapabilities(key, new Set(status.capabilities), Date.now())
  }
  if (!status.capabilities?.includes(capability)) {
    throw new AutomationHostScopeUnsupportedError(message)
  }
}

async function assertExtraAgentArgsSupported(
  authority: AutomationAuthorityRef,
  extraAgentArgs: string | undefined
): Promise<void> {
  if (!hasExtraAgentArgs(extraAgentArgs)) {
    return
  }
  await assertAuthorityCapability(
    authority,
    AUTOMATION_EXTRA_AGENT_ARGS_RUNTIME_CAPABILITY,
    translate(
      'automations.extraAgentArgs.hostUpdateRequired',
      EXTRA_AGENT_ARGS_HOST_UPDATE_REQUIRED
    )
  )
}

/** Old hosts keep their terminal contract; an explicit chat must refuse before a move creates anything. */
export async function prepareAutomationLaunchSetup<
  T extends AutomationCreateInput | AutomationUpdateInput
>(
  authority: AutomationAuthorityRef,
  input: T
): Promise<Omit<T, 'launchSetupPatch'> & Pick<AutomationCreateInput, 'launchSetupPatch'>> {
  if (input.pipeline !== undefined) {
    await assertAuthorityCapability(
      authority,
      'automations.pipeline.v2',
      translate(
        'automations.pipeline.updateRequired',
        'Update Mio on the destination host to save workflow nodes.'
      )
    )
  }
  const { launchSetupPatch, ...legacy } = input
  if (launchSetupPatch === undefined) {
    await assertExtraAgentArgsSupported(authority, input.extraAgentArgs)
    return input
  }
  if (input.extraAgentArgs !== undefined) {
    throw new Error('Save automation arguments through one launch setup change.')
  }
  if (authority.kind === 'desktop') {
    return input
  }
  const status = await sharedCapabilityProbe(authority, capabilityProbeKey(authority))
  const modern =
    launchSetupPatch.sources !== undefined ||
    launchSetupPatch.choices !== undefined ||
    launchSetupPatch.copy !== undefined ||
    (launchSetupPatch.arguments !== undefined &&
      launchSetupPatch.arguments.kind !== 'legacy-extras')
  if (modern) {
    if (!status.capabilities?.includes(AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY)) {
      throw new AutomationHostScopeUnsupportedError(
        'Update Mio on the destination host to keep these agent launch settings, or choose another agent.'
      )
    }
    return input
  }
  if (status.capabilities?.includes(AUTOMATION_SURFACE_RUNTIME_CAPABILITY)) {
    return input
  }
  if (launchSetupPatch.surface === 'chat') {
    throw new AutomationHostScopeUnsupportedError(
      'Update Mio on this host to run automations in Chat.'
    )
  }
  const extraAgentArgs =
    launchSetupPatch.arguments?.kind === 'legacy-extras'
      ? launchSetupPatch.arguments.value
      : undefined
  await assertExtraAgentArgsSupported(authority, extraAgentArgs)
  return { ...legacy, ...(extraAgentArgs !== undefined ? { extraAgentArgs } : {}) }
}

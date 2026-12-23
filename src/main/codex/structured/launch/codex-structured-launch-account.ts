import {
  agentSessionAccountHomesEqual,
  requireLegacyAgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  AgentSessionAcquisitionRefusal,
  launchAccountFencedError,
  launchPreparationFailure
} from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import type {
  CodexStructuredLaunch,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'
import type { StructuredAgentSessionRuntimeDeps } from '../../../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import type { StructuredAgentLaunchBasis } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { moveCodexThreadIntoAccountHome } from '../../history/resume/codex-thread-account-move'
import { assertCodexReplayAccount } from './codex-replay-account'
import { CODEX_STRUCTURED_AGENT } from './codex-structured-agent-definition'
import { resolveProviderChildEnv } from '../../../provider-process/provider-process-launch'

function hasSelectedCodexHome(launch: CodexStructuredLaunch): boolean {
  const env = resolveProviderChildEnv(launch, {})
  if (!launch.codexHome || env.CODEX_HOME !== launch.codexHome) {
    return false
  }
  // A second spelling can shadow the verified home in a Windows child.
  return (
    process.platform !== 'win32' ||
    Object.entries(env).every(
      ([key, value]) => key.toUpperCase() !== 'CODEX_HOME' || value === launch.codexHome
    )
  )
}

export async function resolveCodexAcquisitionLaunch(
  deps: Pick<CodexStructuredSessionAdapterDeps, 'resolveLaunch'>,
  input: StructuredAgentSessionAcquireInput
) {
  const { identity, spawnToken, targetAccount, permissionMode, options } = input
  try {
    const launch = await deps.resolveLaunch({
      identity,
      spawnToken,
      ...(targetAccount ? { targetAccount } : {}),
      ...(input.accountFence ? { accountFence: input.accountFence } : {}),
      ...(permissionMode ? { permissionMode } : {})
    })
    if (input.accountFence) {
      await assertCodexReplayAccount(input.accountFence, launch.codexHome, launch.cwd)
    }
    if (targetAccount) {
      if (!launch.verifyAccount || launch.remoteAgent || !hasSelectedCodexHome(launch)) {
        throw launchAccountFencedError()
      }
      await launch.verifyAccount(launch.codexHome)
    }
    if (options === undefined) {
      return launch
    }
    const { model: _savedNextModel, ...settings } = launch
    return { ...settings, ...(options.model ? { model: options.model } : {}) }
  } catch (error) {
    throw launchPreparationFailure(error)
  }
}

export async function verifyStartedCodexAccount(
  launch: Pick<CodexStructuredLaunch, 'verifyAccount' | 'codexHome'>,
  account: AgentSessionAccountKind | undefined
): Promise<void> {
  try {
    await launch.verifyAccount?.(launch.codexHome)
  } catch {
    // The process exists now. A login change must never authorize a launch replay.
    throw new AgentSessionAcquisitionRefusal(
      'The selected account changed while Codex was starting.',
      'accountSwitchInProgress',
      account
    )
  }
}

export async function prepareCodexChatAccount(
  basis: Pick<StructuredAgentLaunchBasis, 'record' | 'targetAccount' | 'readOnly' | 'accountFence'>,
  prepare: StructuredAgentSessionRuntimeDeps['prepareLaunchAccountHome'],
  launchDirectory: string,
  resumeThreadId: string | null
) {
  const { record, targetAccount, accountFence } = basis
  if (accountFence) {
    const home = requireLegacyAgentSessionAccountHome(accountFence)
    if (targetAccount || !prepare) {
      throw launchAccountFencedError()
    }
    await assertCodexReplayAccount(home, home.path, launchDirectory)
    const selected = await prepare(record, launchDirectory, undefined, home)
    if (!selected || !agentSessionAccountHomesEqual(home, selected)) {
      throw launchAccountFencedError()
    }
    return { accountHome: home, verifyAccount: undefined }
  }
  const recordHome = requireLegacyAgentSessionAccountHome(record.accountHome)
  let check: ((path: string | null) => Promise<void>) | undefined
  const selected = await prepare?.(
    record,
    launchDirectory,
    targetAccount
      ? {
          targetAccount,
          onVerified: (verify) => {
            check = verify
          }
        }
      : undefined
  )
  const accountHome = selected ? requireLegacyAgentSessionAccountHome(selected) : recordHome
  const verifyAccount = async (path: string | null) => {
    if (
      !targetAccount?.current() ||
      !selected ||
      !check ||
      accountHome.variable !== CODEX_STRUCTURED_AGENT.accountHomeVariable ||
      !path ||
      path !== accountHome.path ||
      (targetAccount.accountId === null && path !== getSystemCodexHomePath())
    ) {
      throw launchAccountFencedError()
    }
    await check(targetAccount.accountId === null ? null : path)
    if (!targetAccount.current()) {
      throw launchAccountFencedError()
    }
  }
  if (targetAccount) {
    await verifyAccount(accountHome.path)
  }
  const previous = record.launchedAccount?.accountHome
  const lastHome = previous ? requireLegacyAgentSessionAccountHome(previous) : recordHome
  const changed = !agentSessionAccountHomesEqual(accountHome, lastHome)
  const moved = !agentSessionAccountHomesEqual(accountHome, recordHome)
  if (!basis.readOnly && resumeThreadId && (changed || moved)) {
    await moveCodexThreadIntoAccountHome({
      threadId: resumeThreadId,
      fromHome: changed ? lastHome.path : recordHome.path,
      toHome: accountHome.path,
      mode: !moved ? 'return' : !changed || !previous ? 'fill' : 'move',
      current: targetAccount?.current
    })
    if (targetAccount) {
      await verifyAccount(accountHome.path)
    }
  }
  return { accountHome, verifyAccount: targetAccount ? verifyAccount : undefined }
}

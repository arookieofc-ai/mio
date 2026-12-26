import {
  guardCodexHomeWrites,
  mirrorCodexResourcesOffMain
} from '../../../codex/trust/project-trust/codex-project-trust-worker-client'
import type { NamedCodexHomeGuard } from '../../../codex/trust/project-trust/codex-project-trust-worker-protocol'
import type { CodexManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type { TargetAccount } from '../../../runtime/agent-session/launch/structured-agent-account-route'
import { validAccountId } from '../../../runtime/agent-session/launch/structured-agent-account-route'
import { getSystemCodexHomePath } from '../../../codex/configuration/homes/codex-home-paths'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import { isCodexHistorySharedAcrossAccounts } from './codex-history-sharing'
import type {
  CodexHomeLaunchOptions,
  CodexSelfContainedManagedHomeResolution
} from '../runtime-home-service-types'

export type NamedLaunchOptions = CodexHomeLaunchOptions & {
  onVerified?: (check: (path: string | null) => Promise<void>, guard?: NamedCodexHomeGuard) => void
}

function namedAccount(settings: GlobalSettings, id: string | null): CodexManagedAccount | null {
  if (id === null) {
    return null
  }
  const account = settings.codexManagedAccounts.find(
    (row) =>
      row.id === id &&
      (row.managedHomeRuntime === undefined || row.managedHomeRuntime === 'host') &&
      !row.wslDistro &&
      !row.wslLinuxHomePath &&
      Boolean(row.managedHomePath)
  )
  if (!account) {
    throw new Error('Selected Codex account was not found on this host.')
  }
  return account
}

export async function prepareNamedCodexLaunchHome(
  target: TargetAccount,
  _launchEnv: NodeJS.ProcessEnv | undefined,
  options: NamedLaunchOptions,
  deps: {
    settings: () => GlobalSettings
    resolve: (account: CodexManagedAccount) => Promise<CodexSelfContainedManagedHomeResolution>
    managedAccountsRoot: string
    prepared: (home: string, shared: boolean) => boolean
    prepareHistory: (home: string, shared: boolean, check: () => Promise<void>) => Promise<void>
  }
): Promise<string | null> {
  const { accountId } = target
  if (!target.current() || !validAccountId(accountId)) {
    throw launchAccountFencedError()
  }
  const settings = deps.settings()
  const shared = isCodexHistorySharedAcrossAccounts(settings)
  const selected = namedAccount(settings, accountId)
  const account = selected ? { ...selected } : null
  const system = getSystemCodexHomePath()
  const home = account?.managedHomePath ?? system
  const result = account ? home : null
  if (parseWslUncPath(home)) {
    throw new Error('WSL Codex accounts cannot launch from a host chat.')
  }
  if (account) {
    const resolved = await deps.resolve(account)
    if (resolved.kind !== 'owned' || resolved.homePath !== home) {
      throw new ManagedCodexHomeTemporarilyUnavailableError()
    }
  }
  const guard = account
    ? guardCodexHomeWrites(
        { account, systemHome: system, managedAccountsRoot: deps.managedAccountsRoot },
        () => {}
      )
    : undefined
  const recheck = async (path: string | null = result) => {
    if (path !== result || !target.current() || target.accountId !== accountId) {
      throw launchAccountFencedError()
    }
  }
  await options.assertHome?.(result)
  if (!options.reusePreparedLaunch && guard && account) {
    await deps.prepareHistory(home, shared, recheck)
    await mirrorCodexResourcesOffMain(guard)
    options.deferConfigSync?.({
      runtimeHomePath: home,
      systemHomePath: system,
      apiAccount: account.apiAccount
    })
  }
  options.onVerified?.(recheck, guard)
  return result
}

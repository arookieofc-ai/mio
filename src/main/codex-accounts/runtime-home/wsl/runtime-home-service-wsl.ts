import { join, win32 as pathWin32 } from 'node:path'
import { parseWslUncPath, toLinuxPath } from '../../../../shared/file-access/wsl-paths'
import { normalizeCodexRuntimeSelection } from '../../account-management/runtime-selection'
import { CodexManagedHomePath } from '../../managed-homes/codex-managed-home-path'
import { managedApiProvider } from '../../../providers/accounts/managed-api-provider'
import { resolveAccountRuntimeSelection } from '../../../../shared/agent-accounts/runtime-selection'
import {
  getCodexSelectionLaneKey,
  type CodexAccountSelectionTarget
} from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import { getDefaultWslDistro, getWslHome } from '../../../wsl/discovery/distro-catalog'
import { hasRecordedLegacyWslCodexPane } from '../../../codex/configuration/homes/codex-pane-account-registry'
import {
  startLegacyWslRuntimeAuthDrain,
  type LegacyWslRuntimeAuthDestination
} from '../../legacy-wsl-auth-drain/legacy-wsl-runtime-auth-drain'
import { readWslCodexAuths, type WslCodexAuthRead } from './wsl-codex-auth-batch-reader'
import type { CodexManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type { CodexRateLimitHomeResolution } from '../runtime-home-service-types'
import { CodexRuntimeHomeWslCore } from '../credentials/runtime-home-service-wsl-core'

export abstract class CodexRuntimeHomeWsl extends CodexRuntimeHomeWslCore {
  protected getPreparedWslRateLimitHome(
    target: CodexAccountSelectionTarget,
    pinnedWslDistro?: string
  ): CodexRateLimitHomeResolution {
    // Unpinned polls pin the resolved default, as they always read that distro's lane.
    const distro = pinnedWslDistro ?? this.resolveWslDefaultTarget(target).wslDistro?.trim()
    if (!distro || process.platform !== 'win32') {
      return { kind: 'skip' }
    }
    const home = this.resolveWslCodexHomeForSelection(target, {
      pinnedWslDistro: distro
    })
    if (!home?.path) {
      return { kind: 'skip' }
    }
    return {
      kind: 'ready',
      codexHomePath: home.path,
      ...(home.account
        ? {
            readingAccount: {
              accountId: home.account.id,
              runtime: 'wsl',
              wslDistro: distro,
              apiAccount: home.account.apiAccount
            }
          }
        : {})
    }
  }

  /**
   * `probeHome: false` never runs wsl.exe for the guest home: an uncached one reads as unknown.
   * `pinnedWslDistro` names the distro for paths, probes and the account lane, as launch's target does.
   */
  protected getWslCodexHomePathForSelection(
    target: CodexAccountSelectionTarget,
    options: { probeHome?: boolean; pinnedWslDistro?: string } = {}
  ): string | null {
    const resolved = this.resolveWslCodexHomeForSelection(target, options)
    if (!resolved) {
      throw new Error('The selected Codex account is unavailable in this WSL distro.')
    }
    return resolved.path
  }

  protected async prepareWslLaunchHome(
    target: CodexAccountSelectionTarget
  ): Promise<{ path: string | null; account: CodexManagedAccount | null }> {
    const resolved = this.resolveWslCodexHomeForSelection(target, {})
    if (!resolved) {
      throw new Error('The selected Codex account is unavailable in this WSL distro.')
    }
    if (resolved.account && resolved.path) {
      await (resolved.account.apiAccount
        ? managedApiProvider('codex', resolved.path, resolved.account.id).assertReady()
        : new CodexManagedHomePath().assert(resolved.path, resolved.account.id))
    }
    return resolved
  }

  /** An invalid selection must never launch or fetch quota using System default. */
  private resolveWslCodexHomeForSelection(
    target: CodexAccountSelectionTarget,
    options: { probeHome?: boolean; pinnedWslDistro?: string }
  ): { path: string | null; account: CodexManagedAccount | null } | null {
    const settings = this.store.getSettings()
    const pathTarget: CodexAccountSelectionTarget = options.pinnedWslDistro
      ? { runtime: 'wsl', wslDistro: options.pinnedWslDistro }
      : this.resolveWslDefaultTarget(target)
    if (process.platform !== 'win32' || !pathTarget.wslDistro?.trim()) {
      return null
    }
    const selection = resolveAccountRuntimeSelection(normalizeCodexRuntimeSelection(settings), {
      runtime: 'wsl',
      wslDistro: pathTarget.wslDistro ?? null
    })
    if (selection.kind === 'conflict') {
      return null
    }
    if (selection.accountId) {
      const account = this.getActiveAccount(settings.codexManagedAccounts, selection.accountId)
      const path = account && this.getWslLaunchCodexHomePath(account, pathTarget.wslDistro?.trim())
      return path ? { path, account } : null
    }
    return {
      path: this.getWslSystemCodexHomePath(pathTarget, options),
      account: null
    }
  }

  protected getWslLaunchCodexHomePath(
    account: CodexManagedAccount,
    targetDistro: string | undefined
  ): string | null {
    const path = this.getWslManagedHomePath(account)
    if (
      targetDistro &&
      path &&
      parseWslUncPath(path)?.distro.toLowerCase() !== targetDistro.toLowerCase()
    ) {
      return null
    }
    return path
  }

  protected startLegacyWslAuthDrain(
    target: CodexAccountSelectionTarget,
    options: { throwOnFailure?: boolean } = {}
  ): Promise<void> {
    if (process.platform !== 'win32') {
      return Promise.resolve()
    }
    const distro = target.wslDistro?.trim() || getDefaultWslDistro()
    if (!distro) {
      return Promise.resolve()
    }
    const guestHome = getWslHome(distro)
    const guestHomeLinuxPath = guestHome ? toLinuxPath(guestHome).trim() : ''
    if (!guestHomeLinuxPath.startsWith('/')) {
      return Promise.resolve()
    }
    let legacyPanePresent = true
    try {
      legacyPanePresent = hasRecordedLegacyWslCodexPane(getCodexSelectionLaneKey(target))
    } catch (error) {
      // Unknown pane liveness preserves source auth while allowing promotion before direct-home launch.
      console.warn('[codex-wsl-auth-drain] Pane registry unavailable; preserving source:', error)
    }
    return startLegacyWslRuntimeAuthDrain(
      {
        distro,
        guestHomeLinuxPath,
        legacyPanePresent,
        resolveDestination: (runtimeAuthContents) =>
          this.resolveLegacyWslAuthDestination(distro, runtimeAuthContents)
      },
      options
    )
  }

  protected async resolveLegacyWslAuthDestination(
    distro: string,
    runtimeAuthContents: string
  ): Promise<LegacyWslRuntimeAuthDestination | null> {
    const accountHomes = this.store.getSettings().codexManagedAccounts.flatMap((account) => {
      const wslHome = account.apiAccount ? null : this.getWslManagedHomeIdentity(account)
      return wslHome?.distro.toLowerCase() === distro.toLowerCase()
        ? [{ account, linuxPath: wslHome.linuxHomePath }]
        : []
    })
    const accounts = accountHomes.map(({ account }) => account)
    const systemHome = this.getWslSystemCodexHomePath({ runtime: 'wsl', wslDistro: distro })
    const parsedSystemHome = systemHome ? parseWslUncPath(systemHome) : null
    let reads: WslCodexAuthRead[]
    try {
      reads = await readWslCodexAuths(distro, [
        ...accountHomes.map(({ linuxPath }) => linuxPath),
        ...(parsedSystemHome ? [parsedSystemHome.linuxPath] : [])
      ])
    } catch {
      reads = accountHomes.map(() => ({ kind: 'unreadable' }))
      if (parsedSystemHome) {
        reads.push({ kind: 'unreadable' })
      }
    }
    const authReads = new Map<string, WslCodexAuthRead>(
      accountHomes.map(({ account }, index) => [account.id, reads[index] ?? { kind: 'unreadable' }])
    )
    const match = this.findManagedAccountForRuntimeAuth(runtimeAuthContents, undefined, {
      accounts,
      authReads
    })
    if (match.kind === 'ambiguous') {
      return null
    }
    if (match.kind === 'matched') {
      const accountHome = accountHomes.find(({ account }) => account.id === match.account.id)
      if (!accountHome) {
        return null
      }
      return {
        authContents: match.managedAuthContents,
        linuxHomePath: accountHome.linuxPath
      }
    }

    if (!systemHome || !parsedSystemHome) {
      return null
    }
    const systemAuth = reads[accountHomes.length] ?? { kind: 'unreadable' }
    if (systemAuth.kind !== 'present') {
      return null
    }
    return this.runtimeAuthMatchesSystemDefaultIdentity(runtimeAuthContents, systemAuth.contents)
      ? { authContents: systemAuth.contents, linuxHomePath: parsedSystemHome.linuxPath }
      : null
  }

  protected joinWslPath(basePath: string, ...segments: string[]): string {
    return parseWslUncPath(basePath)
      ? pathWin32.join(basePath, ...segments)
      : join(basePath, ...segments)
  }

  protected resolveWslDefaultTarget(
    target: CodexAccountSelectionTarget
  ): CodexAccountSelectionTarget {
    if (target.runtime !== 'wsl' || target.wslDistro?.trim()) {
      return target
    }
    const defaultDistro = getDefaultWslDistro()
    return defaultDistro ? { runtime: 'wsl', wslDistro: defaultDistro } : target
  }
}

import { posix } from 'node:path'
import { managedApiProvider } from '../../../providers/accounts/managed-api-provider'
import {
  CLAUDE_INJECTED_CONFIG_DIR_ENV,
  CLAUDE_PROFILE_POINTER_ENV,
  CLAUDE_PROFILE_SETUP_FAILED_MESSAGE
} from '../../../../shared/agent-accounts/claude/claude-profile-routing'
import {
  toWindowsWslUncPath,
  windowsDrivePathToLinux,
  wslUncPathToLinux
} from '../../../../shared/file-access/wsl-paths'
import { resolveAccountRuntimeSelection } from '../../../../shared/agent-accounts/runtime-selection'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import { getWslHomeAsync, listRunningWslDistrosAsync } from '../../../wsl/discovery/distro-catalog'
import { blockedWslDistroForPath } from '../../../wsl/filesystem/wsl-unc-access-gate'
import type { ClaudeProfileDescriptor } from '../claude-profile-paths'
import { ownsWslClaudeProfile } from './claude-profile-wsl-ownership'
import type { ClaudeProfileRouterSettings } from '../routing/claude-profile-router'
import {
  claudeProfileMissing,
  claudeProfileSetupFailed
} from '../routing/claude-profile-launch-errors'
import { wslClaudeProfile, wslClaudeProfilePointer } from './claude-profile-wsl-paths'
import {
  guestLogin,
  removePointer,
  runGuestProfile,
  writePointer
} from './claude-profile-wsl-guest-operations'
import { isSameClaudeLogin } from '../../sign-in/claude-account-folder'
import type { ClaudeRuntimeAuthPreparation } from '../../runtime-auth/runtime-auth-types'
import {
  findClaudeAccount,
  getClaudeWslSelectionKey,
  normalizeClaudeRuntimeSelection
} from '../../selection/runtime-selection'

type WslSetup = (distro: string, guestHome: string, accountId: string) => Promise<void>

/** Route each distro through guest-owned profiles, history links, and selection pointers. */
export class ClaudeWslProfileRouter {
  private readonly profileOperations = new Map<string, Promise<void>>()
  private readonly pointerWrites = new Map<string, Promise<void>>()
  constructor(
    private readonly args: {
      getSettings: () => ClaudeProfileRouterSettings
      /** The host's data folder; it names the guest pointer per Mio build. */
      dataRoot: string
      runSetup?: WslSetup
    }
  ) {}

  private accountIn(distro: string): boolean {
    const key = getClaudeWslSelectionKey(distro)
    return this.args
      .getSettings()
      .claudeManagedAccounts.some(
        (account) =>
          account.managedAuthRuntime === 'wsl' &&
          getClaudeWslSelectionKey(account.wslDistro) === key
      )
  }

  /** Startup must not boot stopped distros, nor one a list still names while it stops (E9). */
  async runningDistros(): Promise<string[]> {
    // No WSL account means nothing to publish: skip the `wsl.exe` list (#28000).
    if (
      !this.args.getSettings().claudeManagedAccounts.some((a) => a.managedAuthRuntime === 'wsl')
    ) {
      return []
    }
    const running = await listRunningWslDistrosAsync({ requireConfirmed: true })
    const withAccounts = running.filter((distro) => this.accountIn(distro))
    const settled = await Promise.all(
      withAccounts.map(async (distro) =>
        (await blockedWslDistroForPath('', distro)) ? null : distro
      )
    )
    return settled.filter((distro): distro is string => distro !== null)
  }

  private async guestHome(distro: string): Promise<string> {
    if (!distro.trim() || /[\\/\0\r\n]/.test(distro) || distro === '.' || distro === '..') {
      throw claudeProfileSetupFailed()
    }
    const path = await getWslHomeAsync(distro)
    const home = path && (wslUncPathToLinux(path, distro) ?? windowsDrivePathToLinux(path))
    if (!home?.startsWith('/') || home.startsWith('//') || posix.normalize(home) !== home) {
      throw new Error(`Could not read the home folder of WSL distro ${distro}.`)
    }
    return home
  }

  private async resolve(distro: string) {
    const home = await this.guestHome(distro)
    const selected = this.selectedProfile(home, distro)
    const profile = await this.routed(distro, home, selected)
    if (selected?.accountId !== this.selectedProfile(home, distro)?.accountId) {
      throw claudeProfileSetupFailed()
    }
    return { home, selected, profile }
  }

  /** Reuse a matching guest System default login until the account signs in separately. */
  private async routed(
    distro: string,
    home: string,
    selected: ClaudeProfileDescriptor | null
  ): Promise<ClaudeProfileDescriptor | null> {
    if (!selected) {
      return null
    }
    if (!(await ownsWslClaudeProfile(selected, true))) {
      throw claudeProfileMissing()
    }
    const saved = findClaudeAccount(this.args.getSettings(), selected.accountId)
    if (!saved) {
      throw claudeProfileMissing()
    }
    if (saved.apiAccount || (await guestLogin(distro, posix.join(selected.home, '.claude.json')))) {
      return selected
    }
    const systemDefault = await guestLogin(distro, posix.join(home, '.claude.json'))
    return systemDefault && isSameClaudeLogin(saved, systemDefault) ? null : selected
  }

  private selectedProfile(home: string, distro: string): ClaudeProfileDescriptor | null {
    const settings = this.args.getSettings()
    const selection = resolveAccountRuntimeSelection(normalizeClaudeRuntimeSelection(settings), {
      runtime: 'wsl',
      wslDistro: distro
    })
    if (selection.kind === 'conflict') {
      throw claudeProfileMissing()
    }
    const id = selection.accountId
    if (!id) {
      return null
    }
    return this.accountProfile(home, distro, id)
  }

  private accountProfile(
    home: string,
    distro: string,
    id: string,
    allowNewOrLegacy = false
  ): ClaudeProfileDescriptor {
    const account = findClaudeAccount(this.args.getSettings(), id)
    const { profile } = wslClaudeProfile(home, distro, id)
    if (allowNewOrLegacy && !account) {
      return profile
    }
    if (
      !account ||
      account.managedAuthRuntime !== 'wsl' ||
      getClaudeWslSelectionKey(account.wslDistro) !== getClaudeWslSelectionKey(distro)
    ) {
      throw claudeProfileMissing()
    }
    const saved =
      wslUncPathToLinux(account.managedAuthPath, distro) ??
      windowsDrivePathToLinux(account.managedAuthPath)
    // Legacy accounts may sign in again, but only in the newly derived profile.
    const legacy =
      !account.wslLinuxAuthPath?.includes('/claude-profiles/') &&
      !saved?.includes('/claude-profiles/')
    if (
      !(allowNewOrLegacy && legacy) &&
      (account.wslLinuxAuthPath !== profile.home || saved !== profile.home)
    ) {
      throw claudeProfileMissing()
    }
    return profile
  }

  private pointerIn(home: string): string {
    return posix.join(home, wslClaudeProfilePointer(this.args.dataRoot))
  }

  /** Publish the pointer before background setup; remove it when no accounts remain. */
  async publish(distro: string): Promise<void> {
    await this.syncPointer(distro, 'publish')
  }

  prepareLaunch(distro: string): Promise<ClaudeRuntimeAuthPreparation> {
    return this.syncPointer(distro, 'launch')
  }

  // Resolve inside the queue so a slow launch cannot overwrite a later switch or removal.
  private syncPointer(distro: string, operation: 'publish' | 'launch') {
    const key = getClaudeWslSelectionKey(distro)
    return runKeyedSerializedOperation(this.pointerWrites, key, async () => {
      const { home, selected, profile } = await this.resolve(distro)
      const account = selected && findClaudeAccount(this.args.getSettings(), selected.accountId)
      if (selected && !account) {
        throw claudeProfileMissing()
      }
      if (operation === 'launch' && profile && account?.apiAccount) {
        await managedApiProvider(
          'claude',
          toWindowsWslUncPath(profile.home, distro),
          profile.accountId
        ).assertReady()
      }
      const checkSelection = () => {
        if (selected?.accountId !== this.selectedProfile(home, distro)?.accountId) {
          throw claudeProfileSetupFailed()
        }
      }
      checkSelection()
      if (this.accountIn(distro)) {
        await writePointer(distro, this.pointerIn(home), profile?.home ?? '')
      } else if (operation === 'publish') {
        await removePointer(distro, this.pointerIn(home))
      }
      checkSelection()
      if (account && !account.apiAccount && (operation === 'publish' || profile)) {
        this.refreshInBackground(distro, home, account.id)
      }
      return this.preparationFor(distro, home, profile)
    })
  }

  /** Compare pre-routing terminals against the selection; null means no account is selected. */
  async systemDefaultRunsAnotherAccount(distro: string): Promise<boolean | null> {
    const { home, selected } = await this.resolve(distro)
    if (!selected) {
      return null
    }
    const account = findClaudeAccount(this.args.getSettings(), selected.accountId)
    if (account?.apiAccount) {
      return true
    }
    const login = (await guestLogin(distro, posix.join(selected.home, '.claude.json'))) ?? account
    const systemDefault = await guestLogin(distro, posix.join(home, '.claude.json'))
    return !login || !systemDefault || !isSameClaudeLogin(login, systemDefault)
  }

  /** Read usage from the same guest login the account would launch with. */
  async accountUsagePreparation(
    distro: string,
    accountId: string
  ): Promise<ClaudeRuntimeAuthPreparation> {
    const home = await this.guestHome(distro)
    const profile = this.accountProfile(home, distro, accountId)
    const routed = await this.routed(distro, home, profile)
    return this.preparationFor(distro, home, routed)
  }

  async preparation(distro: string): Promise<ClaudeRuntimeAuthPreparation> {
    const { home, profile } = await this.resolve(distro)
    return this.preparationFor(distro, home, profile)
  }

  prepareAccount(distro: string, accountId: string, authMethod?: 'api-key'): Promise<string> {
    return runKeyedSerializedOperation(this.profileOperations, accountId, async () => {
      const home = await this.guestHome(distro)
      const profile = this.accountProfile(home, distro, accountId, true)
      const account = findClaudeAccount(this.args.getSettings(), accountId)
      const setup =
        authMethod === 'api-key' || account?.apiAccount
          ? runGuestProfile(distro, home, accountId, 'prepare-api')
          : (this.args.runSetup ?? runGuestProfile)(distro, home, accountId)
      await setup.catch((error: unknown) => {
        console.warn('[claude-profile] WSL account setup failed:', error)
        throw new Error(CLAUDE_PROFILE_SETUP_FAILED_MESSAGE)
      })
      if (!(await ownsWslClaudeProfile(profile, true))) {
        throw claudeProfileSetupFailed()
      }
      return profile.home
    })
  }

  removeAccount(distro: string, accountId: string): Promise<void> {
    return runKeyedSerializedOperation(this.profileOperations, accountId, async () => {
      const home = await this.guestHome(distro)
      this.accountProfile(home, distro, accountId, true)
      await runGuestProfile(distro, home, accountId, 'remove')
    })
  }

  private preparationFor(
    distro: string,
    home: string,
    profile: ClaudeProfileDescriptor | null
  ): ClaudeRuntimeAuthPreparation {
    const configHome = profile?.home ?? posix.join(home, '.claude')
    return {
      configDir: toWindowsWslUncPath(configHome, distro),
      runtime: 'wsl',
      wslDistro: distro,
      wslLinuxConfigDir: configHome,
      envPatch: {
        [CLAUDE_PROFILE_POINTER_ENV]: `~/${wslClaudeProfilePointer(this.args.dataRoot)}`,
        ...(profile
          ? { CLAUDE_CONFIG_DIR: profile.home, [CLAUDE_INJECTED_CONFIG_DIR_ENV]: profile.home }
          : {})
      },
      provenance: profile ? `profile:${profile.accountId}:wsl:${distro}` : `wsl:${distro}:system`,
      ...(profile
        ? {
            readingAccount: {
              accountId: profile.accountId,
              runtime: 'wsl',
              wslDistro: distro,
              apiAccount: findClaudeAccount(this.args.getSettings(), profile.accountId)?.apiAccount
            }
          }
        : {})
    }
  }

  private refreshInBackground(distro: string, home: string, accountId: string): void {
    if (this.profileOperations.has(accountId)) {
      return
    }
    runKeyedSerializedOperation(this.profileOperations, accountId, () =>
      (this.args.runSetup ?? runGuestProfile)(distro, home, accountId)
    ).catch((error: unknown) => {
      console.warn('[claude-profile] WSL account setup failed:', error)
    })
  }
}

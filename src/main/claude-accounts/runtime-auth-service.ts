import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { toWindowsWslUncPath } from '../../shared/file-access/wsl-paths'
import { resolveLocalAccountRuntimeTarget } from '../../shared/agent-accounts/local-account-runtime'
import { CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE } from '../../shared/agent-accounts/claude/claude-sign-in-link'
import type { Store } from '../persistence/loading-store/store'
import { isWslDistroRunning } from '../wsl/discovery/wsl-background-distro-gate'
import { confirmUnregisteredWslDistro } from '../wsl/discovery/wsl-distro-registration-check'
import { getDefaultWslDistro, getWslHome } from '../wsl/discovery/distro-catalog'
import { ClaudeProfileRouter } from './profiles/routing/claude-profile-router'
import { isClaudeAccountFolderMismatchedAsync } from './profiles/routing/claude-account-usage-preparation'
import { ClaudeWslProfileRouter } from './profiles/wsl/claude-profile-wsl-router'
import {
  installClaudeObservedConfigDirs,
  installClaudeProfileRouter,
  installClaudeWslProfileRouter
} from './profiles/routing/claude-profile-installed-router'
import { ClaudeObservedConfigDirs } from './profiles/routing/claude-observed-config-dirs'
import {
  getSelectedClaudeAccountIdForTarget,
  type ClaudeAccountSelectionTarget
} from './selection/runtime-selection'
import type { ClaudeRuntimeAuthPreparation } from './runtime-auth/runtime-auth-types'

/** `readPath` exposes a guest configDir to the host through UNC on WSL. */
export type ClaudeAccountFolder = { configDir: string; readPath: string }

export class ClaudeRuntimeAuthService {
  readonly router: ClaudeProfileRouter
  private readonly wslRouter?: ClaudeWslProfileRouter
  private readonly dataRoot = getAppEnvironment().getPath('userData')
  private mutationQueue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly store: Pick<Store, 'getSettings'>,
    private readonly isDistroRunning: (distro: string) => Promise<boolean> = isWslDistroRunning
  ) {
    const args = { getSettings: () => store.getSettings(), dataRoot: this.dataRoot }
    this.router = new ClaudeProfileRouter(args)
    installClaudeProfileRouter(this.router)
    installClaudeObservedConfigDirs(
      new ClaudeObservedConfigDirs(join(this.dataRoot, 'claude-observed-config-dirs.json'), () =>
        store.getSettings()
      )
    )
    this.wslRouter = process.platform === 'win32' ? new ClaudeWslProfileRouter(args) : undefined
    installClaudeWslProfileRouter(this.wslRouter)
    void this.publishAll().catch((error: unknown) => {
      console.warn('[claude-runtime-auth] Failed to publish the Claude account selection:', error)
    })
  }

  async prepareForClaudeLaunch(
    target?: ClaudeAccountSelectionTarget
  ): Promise<ClaudeRuntimeAuthPreparation> {
    const wsl = this.wslRouteFor(target)
    return wsl ? wsl.router.prepareLaunch(wsl.distro) : this.router.prepareLaunch()
  }

  async prepareForRateLimitFetch(
    target?: ClaudeAccountSelectionTarget
  ): Promise<ClaudeRuntimeAuthPreparation> {
    try {
      const wsl = this.wslRouteFor(target)
      // Background quota polls must not boot stopped distros.
      if (wsl && !(await this.isDistroRunning(wsl.distro))) {
        throw new Error(`WSL distro ${wsl.distro} is not running.`)
      }
      if (wsl) {
        return await wsl.router.preparation(wsl.distro)
      }
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const selected = this.router.selectedProfile()
        if (!selected) {
          return this.router.preparation()
        }
        const mismatched = await isClaudeAccountFolderMismatchedAsync(
          this.router,
          selected.accountId,
          this.store.getSettings().claudeManagedAccounts
        )
        const current = this.router.selectedProfile()
        if (current?.accountId !== selected.accountId) {
          continue
        }
        if (mismatched) {
          return {
            configDir: selected.home,
            envPatch: {},
            provenance: 'profile:unavailable',
            usageError: CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE
          }
        }
        return this.router.preparation()
      }
      return {
        configDir: '',
        envPatch: {},
        provenance: 'profile:unavailable',
        usageError: 'Claude account selection changed while reading auth.'
      }
    } catch (error) {
      // An unavailable account must not interrupt polling other providers.
      return {
        configDir: '',
        envPatch: {},
        provenance: 'profile:unavailable',
        usageError: error instanceof Error ? error.message : String(error)
      }
    }
  }

  async syncForCurrentSelection(target?: ClaudeAccountSelectionTarget): Promise<void> {
    await this.serializeMutation(async () => {
      // Clearing an unnamed WSL selection clears every distro, including their live launch pointers.
      if (target?.runtime === 'wsl' && !target.wslDistro?.trim()) {
        await this.publishRunningWsl()
        return
      }
      const wsl = this.wslRouteFor(target)
      if (wsl) {
        try {
          await wsl.router.publish(wsl.distro)
        } catch (error) {
          if (
            getSelectedClaudeAccountIdForTarget(this.store.getSettings(), target) ||
            !(await confirmUnregisteredWslDistro(wsl.distro))
          ) {
            throw error
          }
        }
      } else {
        this.router.publish()
      }
    })
  }

  /** Startup and rollback must not boot stopped distros. */
  async publishAll(): Promise<void> {
    await this.serializeMutation(async () => {
      this.router.publish()
      await this.publishRunningWsl()
    })
  }

  private async publishRunningWsl(): Promise<void> {
    const router = this.wslRouter
    if (router) {
      const distros = await router.runningDistros()
      const results = await Promise.allSettled(distros.map((distro) => router.publish(distro)))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) {
        throw failure.reason
      }
    }
  }

  async prepareAccountFolder(
    accountId: string,
    target: ClaudeAccountSelectionTarget,
    authMethod?: 'api-key'
  ): Promise<ClaudeAccountFolder> {
    const wsl = this.wslRouteFor(target)
    if (!wsl) {
      const home = await this.router.prepareAccount(accountId)
      return { configDir: home, readPath: home }
    }
    const home = await wsl.router.prepareAccount(wsl.distro, accountId, authMethod)
    return { configDir: home, readPath: toWindowsWslUncPath(home, wsl.distro) }
  }

  async removeAccountFolder(
    accountId: string,
    target: ClaudeAccountSelectionTarget
  ): Promise<void> {
    const wsl = this.wslRouteFor(target)
    if (!wsl) {
      await this.router.removeAccount(accountId)
      return
    }
    try {
      await wsl.router.removeAccount(wsl.distro, accountId)
    } catch (error) {
      if (!(await confirmUnregisteredWslDistro(wsl.distro))) {
        throw error
      }
    }
  }

  /** Install skills and plugins in System default so accounts can share them. */
  getRuntimeConfigDir(target?: ClaudeAccountSelectionTarget): string {
    const wsl = this.wslRouteFor(target)
    if (!wsl) {
      return this.router.systemDefaultHome()
    }
    const home = getWslHome(wsl.distro)
    if (!home) {
      throw new Error(`Could not read the home folder of WSL distro ${wsl.distro}.`)
    }
    return join(home, '.claude')
  }

  private wslRouteFor(
    target?: ClaudeAccountSelectionTarget
  ): { router: ClaudeWslProfileRouter; distro: string } | null {
    const effective = this.resolveTarget(target)
    if (effective.runtime !== 'wsl') {
      return null
    }
    const distro = effective.wslDistro?.trim()
    if (!this.wslRouter || !distro) {
      throw new Error('Could not resolve the WSL distro for this Claude account.')
    }
    return { router: this.wslRouter, distro }
  }

  /** An unspecified WSL distro uses the default, matching Claude launches. */
  private resolveTarget(target?: ClaudeAccountSelectionTarget): ClaudeAccountSelectionTarget {
    const effective =
      target ??
      // Ignore stale cross-platform WSL pins outside Windows.
      (process.platform === 'win32'
        ? resolveLocalAccountRuntimeTarget(this.store.getSettings())
        : { runtime: 'host' as const })
    if (effective.runtime !== 'wsl' || effective.wslDistro?.trim()) {
      return effective
    }
    const defaultDistro = getDefaultWslDistro()
    return defaultDistro ? { runtime: 'wsl', wslDistro: defaultDistro } : effective
  }

  private serializeMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn)
    this.mutationQueue = next.catch(() => {})
    return next
  }
}

/**
 * A WSL host's own Claude launches refresh the selected account folder from the distro user's
 * ~/.claude first, as the desktop's launches into the distro do. Without it the folder stays as it
 * was when the account was added: Claude replays its first-run screens and misses settings changes.
 */
import { homedir } from 'node:os'
import { posix } from 'node:path'
import type { HostAccountLaunchEnv } from '../../../shared/agent-launch/startup/host-account-launch-env'
import { ownsWslClaudeProfile } from '../../claude-accounts/profiles/wsl/claude-profile-wsl-ownership'
import type { ClaudeProfileSetupReport } from '../../claude-accounts/profiles/setup/claude-profile-setup'
import { wslClaudeProfile } from '../../claude-accounts/profiles/wsl/claude-profile-wsl-paths'
import { provisionWslClaudeAccountProfile } from '../../claude-accounts/profiles/wsl/claude-profile-wsl-provision'
import { isNativeApiHome } from '../../providers/accounts/native-api-home'
import { assertApiProviderReady } from '../../providers/accounts/native-api-provider'

/** The desktop router's cap: a slow refresh delays a launch this long, then runs alongside it. */
const REFRESH_WAIT_MS = 5_000

type Provision = (
  userHome: string,
  distro: string,
  accountId: string
) => Promise<ClaudeProfileSetupReport>

export function createWslHostClaudeProfileRefresh(
  args: {
    userHome?: string
    provision?: Provision
    waitMs?: number
  } = {}
): (launchEnv: HostAccountLaunchEnv) => Promise<void> {
  const userHome = args.userHome ?? homedir()
  const provision = args.provision ?? provisionWslClaudeAccountProfile
  const running = new Map<string, Promise<void>>()

  return async (launchEnv) => {
    const configDir = launchEnv.claude.CLAUDE_CONFIG_DIR
    if (!configDir) {
      return
    }
    const accountId = posix.basename(posix.dirname(configDir))
    const { profile } = wslClaudeProfile(userHome, launchEnv.wslDistro, accountId)
    const distro = process.env.WSL_DISTRO_NAME
    if (
      (distro && distro.toLowerCase() !== launchEnv.wslDistro.toLowerCase()) ||
      profile.home !== configDir ||
      !(await ownsWslClaudeProfile(profile, true))
    ) {
      throw new Error('The selected Claude account folder is unavailable in this WSL distro.')
    }
    if (await isNativeApiHome(configDir)) {
      return assertApiProviderReady('claude', configDir)
    }
    let refresh = running.get(accountId)
    if (!refresh) {
      refresh = provision(userHome, launchEnv.wslDistro, accountId)
        .then((report) => {
          if (report.outcome !== 'prepared' || report.warnings.length > 0) {
            console.warn('[claude-profile] WSL host account refresh was incomplete:', report)
          }
        })
        .catch((error: unknown) => {
          console.warn('[claude-profile] WSL host account refresh failed:', error)
        })
        .finally(() => running.delete(accountId))
      running.set(accountId, refresh)
    }
    // Why capped and never thrown: a set-up folder runs on its last refresh rather than not at all.
    const waitMs = args.waitMs ?? REFRESH_WAIT_MS
    await Promise.race([refresh, new Promise((resolve) => setTimeout(resolve, waitMs).unref())])
  }
}

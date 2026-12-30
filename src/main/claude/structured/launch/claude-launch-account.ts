import type { ClaudeAccountRecipe } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-acquired-account'
import type { ClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-router'
import {
  applyClaudeEnvPatch,
  applyClaudeLaunchPreparation
} from '../../../claude-accounts/runtime-auth/environment'
import {
  defaultClaudeConfigDir,
  claudeConfigDirEnvPatch,
  withoutInheritedClaudeConfigDir
} from './claude-config-dir-pin'
import { resolveStructuredClaudeAccountHomePath } from '../../../runtime/agent-session/environment/structured-agent-account-home'
import { CLAUDE_PROFILE_POINTER_ENV } from '../../../../shared/agent-accounts/claude/claude-profile-routing'
import { MIOD_WSL_HOST_ENV } from '../../../../shared/remote-runtime/serve-supervisor/miod-server-launch-env'
import { isWslGuestProcessAsync } from '../../../wsl/filesystem/wsl-guest-windows-drive-path'
import { readEnvironmentVariable } from '../../../../shared/shell/launch/environment-overlay'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { readUserClaudeConfigDirAsSet } from '../../../claude-accounts/profiles/claude-profile-paths'
import {
  claudeProfileMissing,
  claudeProfileSetupFailed
} from '../../../claude-accounts/profiles/routing/claude-profile-launch-errors'
import {
  validAccountId,
  type TargetAccount
} from '../../../runtime/agent-session/launch/structured-agent-account-route'
import type { StructuredAgentLaunchBasis } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  agentSessionAccountHome,
  agentSessionAccountHomesEqual
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { CLAUDE_STRUCTURED_AGENT } from '../claude-structured-agent-definition'
import { claudeProbeEnv, type ClaudeChildEnvSources } from './claude-structured-child-env'

/** A WSL host has no local router; its desktop sends the profile pointer for every account choice. */
export async function followsDesktopClaudeSelection(
  overlay: Record<string, string> | undefined,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  return (
    Boolean(overlay?.[CLAUDE_PROFILE_POINTER_ENV]) &&
    env[MIOD_WSL_HOST_ENV] === '1' &&
    (await isWslGuestProcessAsync(env, platform))
  )
}

/** The account a launch runs under is the current selection; the receipt records what it used. */
export async function prepareClaudeLaunchAccount(
  router: ClaudeProfileRouter | undefined,
  env: Record<string, string>,
  recordHome: string,
  followDesktopSelection = false
): Promise<ClaudeAccountRecipe> {
  if (!router) {
    const home = followDesktopSelection ? defaultClaudeConfigDir(env) : recordHome
    return { route: 'system', home, configDir: env.CLAUDE_CONFIG_DIR ?? null }
  }
  const preparation = await router.prepareLaunch()
  const home =
    preparation.provenance === 'system'
      ? await resolveStructuredClaudeAccountHomePath({
          launchEnv: env,
          wslDistro: null,
          getClaudeConfigDirectory: () => router.systemDefaultHome()
        })
      : preparation.configDir
  applyClaudeEnvPatch(env, preparation.envPatch)
  return preparation.provenance.startsWith('profile:')
    ? { route: 'managed', accountId: preparation.provenance.slice('profile:'.length), home }
    : { route: 'system', home, configDir: env.CLAUDE_CONFIG_DIR ?? null }
}

/** Pins the account a launch would run under now, without preparing its folder: managed settings
 *  can refuse flags per account, so flag checks must ask as that account. */
export async function withClaudeLaunchAccountPin(
  router: ClaudeProfileRouter | undefined,
  env: Record<string, string>,
  recordHome: string,
  followDesktopSelection = false
): Promise<Record<string, string>> {
  const home = await claudeLaunchAccountHome(router, env, recordHome, followDesktopSelection)
  return { ...env, ...claudeConfigDirEnvPatch(home, { env }) }
}

/** The home a launch runs under now: the current selection, not the record's old home. */
export async function claudeLaunchAccountHome(
  router: Pick<ClaudeProfileRouter, 'systemDefaultHome'> | undefined,
  env: Record<string, string>,
  recordHome: string,
  followDesktopSelection = false
): Promise<string> {
  if (router) {
    return resolveStructuredClaudeAccountHomePath({
      launchEnv: env,
      wslDistro: null,
      purpose: 'identity',
      getClaudeConfigDirectory: () => router.systemDefaultHome()
    })
  }
  return followDesktopSelection ? defaultClaudeConfigDir(env) : recordHome
}

/** Which saved account a named start uses: its managed folder, or System default when covered by it. */
function claudeTargetId(router: ClaudeProfileRouter, accountId: string | null): string | null {
  if (accountId === null) {
    return null
  }
  const saved = router.savedAccount(accountId)
  if (!saved || saved.managedAuthRuntime === 'wsl') {
    throw claudeProfileMissing()
  }
  return router.coveredBySystemDefault(accountId) ? null : accountId
}

/** Recheck a prepared recipe against the live router without fencing user auth or login metadata. */
export async function checkClaudeTarget(
  target: TargetAccount,
  router: ClaudeProfileRouter | undefined,
  recipe: ClaudeAccountRecipe
): Promise<void> {
  if (!target.current() || !router || !recipe.home.trim()) {
    throw launchAccountFencedError()
  }
  const configDir = recipe.route === 'system' ? recipe.configDir : null
  const accountId = claudeTargetId(router, target.accountId)
  if (!target.current() || router !== getClaudeProfileRouter()) {
    throw launchAccountFencedError()
  }
  if (
    recipe.route === 'system'
      ? accountId !== null || recipe.home !== (configDir ?? router.systemDefaultHome())
      : accountId === null ||
        accountId !== recipe.accountId ||
        recipe.home !== router.accountHome(accountId)
  ) {
    throw launchAccountFencedError()
  }
}

/** Resolve and prepare a named start's account directory before spawning. */
export async function prepareClaudeTarget(
  router: ClaudeProfileRouter | undefined,
  basis: Pick<StructuredAgentLaunchBasis, 'record' | 'targetAccount' | 'accountFence'>,
  sources: ClaudeChildEnvSources,
  kept: boolean,
  followDesktopSelection: boolean
): Promise<ClaudeAccountRecipe | undefined> {
  const target = basis.targetAccount
  if (!target) {
    return undefined
  }
  if (
    !router ||
    kept ||
    followDesktopSelection ||
    basis.record.location.wslDistro !== null ||
    basis.record.provider !== 'claude' ||
    !target.current() ||
    !validAccountId(target.accountId)
  ) {
    throw launchAccountFencedError()
  }
  const configDir =
    readEnvironmentVariable(sources.overlay ?? {}, 'CLAUDE_CONFIG_DIR')?.trim() ||
    readUserClaudeConfigDirAsSet(sources.inheritedEnv) ||
    router.userConfigDir() ||
    null
  const accountId = claudeTargetId(router, target.accountId)
  if (!target.current() || router !== getClaudeProfileRouter()) {
    throw launchAccountFencedError()
  }
  const home =
    accountId === null ? (configDir ?? router.systemDefaultHome()) : router.accountHome(accountId)
  if (
    basis.accountFence &&
    !agentSessionAccountHomesEqual(
      basis.accountFence,
      agentSessionAccountHome(CLAUDE_STRUCTURED_AGENT, home)
    )
  ) {
    throw launchAccountFencedError()
  }
  if (accountId !== null) {
    const prepared = await router.prepareAccount(accountId).catch(() => {
      throw claudeProfileSetupFailed()
    })
    if (prepared !== home) {
      throw launchAccountFencedError()
    }
  }
  const recipe: ClaudeAccountRecipe =
    accountId === null
      ? { route: 'system', home, configDir }
      : { route: 'managed', accountId, home }
  await checkClaudeTarget(target, router, recipe)
  return recipe
}

/** Pin a guarded launch's env to its recipe, dropping the token that outranks a saved login. */
export function claudeTargetEnv(
  env: Record<string, string>,
  recipe: ClaudeAccountRecipe
): Record<string, string> {
  const pinned = withoutInheritedClaudeConfigDir(env)
  applyClaudeLaunchPreparation(
    pinned,
    recipe.route === 'managed'
      ? { provenance: `profile:${recipe.accountId}`, envPatch: { CLAUDE_CONFIG_DIR: recipe.home } }
      : { provenance: 'system', envPatch: { CLAUDE_CONFIG_DIR: recipe.configDir ?? undefined } }
  )
  return pinned
}

/** The version-probe launch: a guarded recipe pins its own env, otherwise today's selection does. */
export async function claudeAccountProbe(
  sources: ClaudeChildEnvSources,
  cwd: string,
  router: ClaudeProfileRouter | undefined,
  recordHome: string,
  followDesktopSelection: boolean,
  bound: ClaudeAccountRecipe | undefined
): Promise<{
  command: string
  prefixArgs: readonly string[]
  cwd: string
  env: Record<string, string>
}> {
  const probeEnv = claudeProbeEnv(sources)
  return {
    command: sources.command,
    prefixArgs: sources.prefixArgs,
    cwd,
    env: bound
      ? claudeTargetEnv(probeEnv, bound)
      : await withClaudeLaunchAccountPin(router, probeEnv, recordHome, followDesktopSelection)
  }
}

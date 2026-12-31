import { addWslEnvKeys } from '../../../../shared/shell/wsl/wsl-env'
import { gitCredentialPromptGuardEnv } from '../../../../shared/git/commands/git-credential-prompt-env'
import { UNTRANSLATED_GIT_OUTPUT_ENV } from '../../../../shared/git/commands/git-output-locale'

export function gitOptionalLocksDisabledEnv(
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0'
  }
}

/** Git 2.45+ skips partial-clone lazy fetches. On any Git an empty allow list names no transport,
 * so an older Git's lazy fetch child is refused before it connects or scans alternates. */
export const OFFLINE_GIT_ENV = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' }

/** Fail a stalled HTTP(S) transfer instead of waiting for the command deadline. */
export const GIT_HTTP_STALL_GUARD_ENV = {
  GIT_HTTP_LOW_SPEED_LIMIT: '1000',
  GIT_HTTP_LOW_SPEED_TIME: '15'
} as const

export const GIT_SSH_CONNECT_TIMEOUT_SECONDS = 15
export const GIT_SSH_SERVER_ALIVE_INTERVAL_SECONDS = 15
export const GIT_SSH_SERVER_ALIVE_COUNT_MAX = 3

const NONINTERACTIVE_SSH_COMMAND =
  `ssh -o BatchMode=yes -o ConnectTimeout=${GIT_SSH_CONNECT_TIMEOUT_SECONDS} ` +
  `-o ServerAliveInterval=${GIT_SSH_SERVER_ALIVE_INTERVAL_SECONDS} ` +
  `-o ServerAliveCountMax=${GIT_SSH_SERVER_ALIVE_COUNT_MAX}`

/** For reads that must never reach a remote. */
export function offlineGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const next = { ...env, ...OFFLINE_GIT_ENV }
  if (platform === 'win32') {
    addWslEnvKeys(next, Object.keys(OFFLINE_GIT_ENV))
  }
  return next
}

/** Pin Git diagnostics to English so parsers work under any user locale. */
export function untranslatedGitOutputEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, ...UNTRANSLATED_GIT_OUTPUT_ENV }
}

export function promptGuardGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const next = gitCredentialPromptGuardEnv(untranslatedGitOutputEnv(env), platform)
  for (const [key, value] of Object.entries(GIT_HTTP_STALL_GUARD_ENV)) {
    next[key] ??= value
  }
  if (platform === 'win32') {
    addWslEnvKeys(next, Object.keys(GIT_HTTP_STALL_GUARD_ENV))
  }
  return next
}

/** Guard PTYs/hooks without locale pins, which would affect every shell child. */
export function promptGuardShellEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  return gitCredentialPromptGuardEnv(env, platform)
}

/** Prevent unattended credential prompts; preserve caller askpass/SSH overrides. */
export function nonInteractiveGitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const next = promptGuardGitEnv(env, platform)
  if (platform === 'win32') {
    // Decode wsl.exe launch errors as UTF-8 rather than its default UTF-16LE.
    next.WSL_UTF8 = '1'
  }
  if (!next.GIT_SSH_COMMAND && !next.GIT_SSH) {
    next.GIT_SSH_COMMAND = NONINTERACTIVE_SSH_COMMAND
    if (platform === 'win32') {
      // Forward only our SSH override; caller values may be Windows-specific.
      addWslEnvKeys(next, ['GIT_SSH_COMMAND'])
    }
  }
  return next
}

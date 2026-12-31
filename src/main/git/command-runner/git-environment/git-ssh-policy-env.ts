import { addWslEnvKeys } from '../../../../shared/shell/wsl/wsl-env'
import {
  buildGitSshPolicyEnv,
  GIT_SSH_CONFIG_ARGS,
  parseGitSshConfig,
  type GitSshPolicyMode
} from '../../../../shared/git/commands/git-ssh-policy-env'
import { findGitSubcommandIndex } from '../../../../shared/git/commands/git-command-classification'
import { execFileCapture } from '../process-capture/exec-file-capture'
import { resolveGitCommand } from '../host-routing/git-command-resolution'
import { DEFAULT_GIT_MAX_BUFFER, type GitExecOptions } from '../git-exec-options'
import {
  GIT_SSH_CONNECT_TIMEOUT_SECONDS,
  GIT_SSH_SERVER_ALIVE_COUNT_MAX,
  GIT_SSH_SERVER_ALIVE_INTERVAL_SECONDS,
  promptGuardGitEnv
} from './git-process-env'
import { acquireGitAdmission } from '../admission/git-subprocess-admission'

const CORE_SSH_COMMAND_PROBE_TIMEOUT_MS = 2500
// Windows process creation (cold WSL, AV hooks) can eat the deadline; a timeout must not drop core.sshCommand.
const WINDOWS_CORE_SSH_COMMAND_PROBE_TIMEOUT_MS = 10_000

/** OpenSSH keeps the first value per option, so appending leaves any user-configured timeouts intact. */
function withOpenSshConnectionTimeouts(policy: {
  env: NodeJS.ProcessEnv
  mode: GitSshPolicyMode
}): { env: NodeJS.ProcessEnv; mode: GitSshPolicyMode } {
  if (policy.mode !== 'fallback' && policy.mode !== 'configured-openssh') {
    return policy
  }
  const command = policy.env.GIT_SSH_COMMAND
  if (!command) {
    return policy
  }
  const additions: string[] = []
  if (!/\bConnectTimeout\b/i.test(command)) {
    additions.push(`-o ConnectTimeout=${GIT_SSH_CONNECT_TIMEOUT_SECONDS}`)
  }
  if (!/\bServerAliveInterval\b/i.test(command)) {
    additions.push(`-o ServerAliveInterval=${GIT_SSH_SERVER_ALIVE_INTERVAL_SECONDS}`)
  }
  if (!/\bServerAliveCountMax\b/i.test(command)) {
    additions.push(`-o ServerAliveCountMax=${GIT_SSH_SERVER_ALIVE_COUNT_MAX}`)
  }
  if (additions.length === 0) {
    return policy
  }
  return {
    ...policy,
    env: { ...policy.env, GIT_SSH_COMMAND: `${command} ${additions.join(' ')}` }
  }
}

export async function buildNetworkSshPolicyEnv(
  options: GitExecOptions,
  args: readonly string[] = []
): Promise<{
  env: NodeJS.ProcessEnv
  mode: GitSshPolicyMode
}> {
  const promptEnv = promptGuardGitEnv(options.env)
  if (promptEnv.GIT_SSH_COMMAND || promptEnv.GIT_SSH) {
    return { env: promptEnv, mode: 'explicit-env' }
  }

  // A login-shell banner must not become a configured SSH command.
  const subcommandIndex = findGitSubcommandIndex(args)
  const probeArgs = [...args.slice(0, Math.max(0, subcommandIndex)), ...GIT_SSH_CONFIG_ARGS]
  const resolved = resolveGitCommand(probeArgs, options, true, true)
  const grant = await acquireGitAdmission({
    args: probeArgs,
    cwd: options.cwd,
    wslDistro: options.wslDistro,
    tier: options.admissionTier,
    signal: options.signal
  })
  let reportTerminated: () => void = () => {}
  const terminated = new Promise<void>((resolve) => {
    reportTerminated = resolve
  })
  let configured = parseGitSshConfig('')
  try {
    const { stdout } = await execFileCapture(resolved.binary, resolved.args, {
      cwd: resolved.cwd,
      ownedPosixGroup: process.platform !== 'win32' && !resolved.wsl,
      encoding: 'utf-8',
      maxBuffer: DEFAULT_GIT_MAX_BUFFER,
      timeout: Math.min(
        options.timeout && options.timeout > 0 ? options.timeout : Infinity,
        process.platform === 'win32'
          ? WINDOWS_CORE_SSH_COMMAND_PROBE_TIMEOUT_MS
          : CORE_SSH_COMMAND_PROBE_TIMEOUT_MS
      ),
      env: promptEnv,
      signal: options.signal,
      onChildTerminated: reportTerminated,
      // A read-only probe holds only admission, which a lost worker returns.
      workerLossEndsLifetime: true,
      boundOutputAfterExit: true
    })
    const payload = resolved.captured?.readStdout(String(stdout)) ?? String(stdout)
    configured = parseGitSshConfig(payload)
  } catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 1) {
      throw error
    }
  } finally {
    void terminated.then(grant.release)
  }

  const policy = withOpenSshConnectionTimeouts(
    buildGitSshPolicyEnv(promptEnv, configured.command, configured.variant)
  )
  if (resolved.wsl && policy.env.GIT_SSH_COMMAND && policy.env !== promptEnv) {
    addWslEnvKeys(policy.env, ['GIT_SSH_COMMAND'])
  }
  return policy
}

import { win32 as pathWin32 } from 'node:path'
import {
  isWindowsGitBashShellPath,
  resolveWindowsGitBashShellPath
} from '../../pty/shell-startup/git-bash'
import { isPwshAvailable } from '../../pty/shell-startup/pwsh'
import { prepareWindowsPtyAgentEnvironment } from '../../pty/shell-startup/windows-pty-agent-environment'
import { addMioWslInteropEnv } from '../../pty/shell-startup/wsl-mio-env'
import {
  POWERLEVEL10K_WIZARD_DISABLE_ENV,
  seedPowerlevel10kWizardEnv
} from '../../pty/shell-startup/powerlevel10k-wizard-env'
import {
  resolveSafePtyDefaultCwd,
  assertSafeAgentStartupCwd
} from '../../providers/working-directory/default-cwd'
import {
  resolveEffectiveWindowsPowerShell,
  shouldProbeWindowsPowerShellAvailability,
  type WindowsPowerShellShellFamily
} from '../../providers/shell-launch/windows/powershell'
import {
  buildWindowsPowerShellSpawnAttempts,
  type WindowsShellSpawnAttempt
} from '../../providers/shell-launch/windows/shell-fallback-chain'
import {
  MIO_CODEX_LAUNCH_PREFLIGHT_CMD_QUOTE_ENV,
  resolveWindowsShellLaunchArgs
} from '../../providers/shell-launch/windows/shell-args'
import { resolveUnixShellPath } from '../../providers/local-pty/local-pty-executable-spawn'
import { selectShellStartupFeatures } from '../../pty/shell-startup/shell-startup-features'
import { addTerminalHandleToWslEnv, addWslEnvKeys } from '../../../shared/shell/wsl/wsl-env'
import {
  recognizeAgentProcessFromCommandLine,
  type RecognizedAgentProcess
} from '../../../shared/agent-status/process/agent-process-recognition'
import { WINDOWS_GIT_BASH_SHELL } from '../../../shared/shell/launch/windows-terminal-shell'
import { getShellLaunchConfig, resolvePtyShellPath } from '../shell-readiness/shell-ready'
import { resolveWslSessionContext } from './wsl-session-context'
import { resolveNiubashShellPath } from '../../niubash'

import { finalizeDaemonPtyEnvironment, rescrubDaemonPtyEnvironment } from './spawn-environment'
import type { PtySubprocessOptions } from './pty-subprocess'

export type PtyShellLaunchPlan = {
  shellPath: string
  shellArgs: string[]
  spawnCwd: string
  validationCwd: string
  startupCommandDeliveredInShellArgs: boolean
  windowsFallbackAttempts: WindowsShellSpawnAttempt[]
  startupAgentRecognition: RecognizedAgentProcess | null
}

export async function createPtyShellLaunchPlan(
  opts: PtySubprocessOptions,
  env: Record<string, string>
): Promise<PtyShellLaunchPlan> {
  const resolvedWslContext = resolveWslSessionContext(opts)
  let shellPath = resolvedWslContext ? 'wsl.exe' : opts.shellOverride || resolvePtyShellPath(env)
  let shellArgs: string[]
  let startupCommandDeliveredInShellArgs = false
  let windowsFallbackAttempts: WindowsShellSpawnAttempt[] = []
  const startupAgentRecognition = recognizeAgentProcessFromCommandLine(opts.command)
  const requestedCwd = opts.cwd || resolveSafePtyDefaultCwd()
  if (opts.command && startupAgentRecognition) {
    assertSafeAgentStartupCwd(requestedCwd, opts.command)
  }
  let spawnCwd = requestedCwd
  let validationCwd = spawnCwd

  if (process.platform === 'win32') {
    shellPath = await resolveNiubashShellPath(shellPath)
    const normalizedShellFamily = pathWin32.basename(shellPath).toLowerCase()
    const resolvedGitBashPath = resolveWindowsGitBashShellPath(shellPath)
    const resolvedShellFamily: WindowsPowerShellShellFamily =
      normalizedShellFamily === 'powershell.exe' || normalizedShellFamily === 'pwsh.exe'
        ? normalizedShellFamily
        : normalizedShellFamily === 'cmd.exe' || normalizedShellFamily === 'wsl.exe'
          ? normalizedShellFamily
          : undefined
    const shouldProbePwsh = shouldProbeWindowsPowerShellAvailability({
      shellFamily: resolvedShellFamily,
      implementation: opts.terminalWindowsPowerShellImplementation
    })
    const shouldResolvePowerShellFamily =
      opts.terminalWindowsPowerShellImplementation !== undefined ||
      pathWin32.basename(shellPath) === shellPath
    if (resolvedGitBashPath) {
      shellPath = resolvedGitBashPath
    } else if (shellPath.trim() === WINDOWS_GIT_BASH_SHELL) {
      shellPath = 'powershell.exe'
    } else {
      shellPath = shouldResolvePowerShellFamily
        ? (resolveEffectiveWindowsPowerShell({
            shellFamily: resolvedShellFamily,
            implementation: opts.terminalWindowsPowerShellImplementation,
            pwshAvailable: shouldProbePwsh ? isPwshAvailable() : false
          }) ?? shellPath)
        : shellPath
    }
    if (
      pathWin32.basename(shellPath).toLowerCase() === 'cmd.exe' &&
      env.MIO_CODEX_LAUNCH_PREFLIGHT
    ) {
      env[MIO_CODEX_LAUNCH_PREFLIGHT_CMD_QUOTE_ENV] = '"'
    }
    windowsFallbackAttempts = buildWindowsPowerShellSpawnAttempts({
      shellPath,
      cwd: spawnCwd,
      defaultCwd: resolveSafePtyDefaultCwd(),
      wslContext: resolvedWslContext,
      startupCommand: opts.command
    })
    const primaryAttempt = windowsFallbackAttempts[0]
    if (primaryAttempt) {
      shellPath = primaryAttempt.shellPath
      shellArgs = primaryAttempt.shellArgs
      spawnCwd = primaryAttempt.effectiveCwd
      validationCwd = primaryAttempt.validationCwd
      startupCommandDeliveredInShellArgs = primaryAttempt.startupCommandDeliveredInShellArgs
    } else {
      const resolved = resolveWindowsShellLaunchArgs(
        shellPath,
        spawnCwd,
        resolveSafePtyDefaultCwd(),
        resolvedWslContext,
        opts.command,
        env.MIO_CODEX_LAUNCH_PREFLIGHT
      )
      shellArgs = resolved.shellArgs
      spawnCwd = resolved.effectiveCwd
      validationCwd = resolved.validationCwd
      startupCommandDeliveredInShellArgs = resolved.startupCommandDeliveredInShellArgs === true
    }
    if (isWindowsGitBashShellPath(shellPath)) {
      env.CHERE_INVOKING ??= '1'
    }
    const isWslShell = pathWin32.basename(shellPath).toLowerCase() === 'wsl.exe'
    prepareWindowsPtyAgentEnvironment({
      env,
      isWslShell,
      launchWslDistro: resolvedWslContext?.distro,
      hasExplicitKittyWindowId: opts.env?.KITTY_WINDOW_ID !== undefined,
      onInferredWslDistro: (distro) => {
        const resolved = resolveWindowsShellLaunchArgs(
          shellPath,
          requestedCwd,
          resolveSafePtyDefaultCwd(),
          { distro },
          opts.command,
          env.MIO_CODEX_LAUNCH_PREFLIGHT
        )
        shellArgs = resolved.shellArgs
        spawnCwd = resolved.effectiveCwd
        validationCwd = resolved.validationCwd
        startupCommandDeliveredInShellArgs = resolved.startupCommandDeliveredInShellArgs === true
      }
    })
    if (isWslShell) {
      addMioWslInteropEnv(env)
    }
    addTerminalHandleToWslEnv(env)
  } else {
    rescrubDaemonPtyEnvironment(env, opts)
    const preferredShellPath = shellPath
    shellPath = resolveUnixShellPath(shellPath)
    if (shellPath !== preferredShellPath) {
      env.SHELL = shellPath
      console.warn(
        `[daemon/pty] Preferred shell "${preferredShellPath}" is unavailable, fell back to "${shellPath}"`
      )
    }
    const waitsForShellReady = Boolean(opts.command)
    delete env.MIO_SHELL_FEATURES
    const userShellArgs = !opts.command && !opts.launchAgent ? opts.terminalShellArgs : undefined
    const shellLaunch = getShellLaunchConfig(
      shellPath,
      selectShellStartupFeatures({
        shellPath,
        env,
        hasStartupCommand: Boolean(opts.command),
        waitsForShellReady,
        emitsStartupIdentity: waitsForShellReady
      }),
      {
        hasStartupCommand: Boolean(opts.command),
        inheritedXdgDataDirs: env.XDG_DATA_DIRS,
        shellArgs: userShellArgs
      }
    )
    Object.assign(env, shellLaunch.env)
    shellArgs = userShellArgs ?? shellLaunch.args ?? ['-l']
  }

  seedPowerlevel10kWizardEnv(env, { envToDelete: opts.envToDelete })
  if (
    env[POWERLEVEL10K_WIZARD_DISABLE_ENV] !== undefined &&
    process.platform === 'win32' &&
    pathWin32.basename(shellPath).toLowerCase() === 'wsl.exe'
  ) {
    addWslEnvKeys(env, [POWERLEVEL10K_WIZARD_DISABLE_ENV])
  }
  finalizeDaemonPtyEnvironment(env, opts.env, opts.envToDelete)

  return {
    shellPath,
    shellArgs,
    spawnCwd,
    validationCwd,
    startupCommandDeliveredInShellArgs,
    windowsFallbackAttempts,
    startupAgentRecognition
  }
}

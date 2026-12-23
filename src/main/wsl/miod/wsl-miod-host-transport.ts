import { once } from 'node:events'
import { spawnProcess } from '@mio/process-host'
import type { PipedProcessSpawner } from '@mio/process-host/process-spec'
import { buildWslExecArgs } from '../../../shared/shell/wsl/wsl-login-shell-command'
import {
  commandLineLength,
  MAX_COMMAND_LINE_CHARS
} from '../../../shared/shell/launch/windows-command-line-budget'
import type { MiodHostTransport } from '../../managed-server/install/miod-host-transport'
import type { RemoteCommandChannel } from '../../managed-server/install/remote-install-transport'
import {
  createSshOperationAbortError,
  type SshExecOptions
} from '../../ssh/connection/ssh-exec-options'
import { writeStringViaExecStdin } from '../../ssh/file-transfer/ssh-exec-stdin-file-transfer'
import {
  resolveWslInteropSpawnCwd,
  resolveWslInteropSpawnCwdAsync
} from '../execution/wsl-interop-spawn-directory'
import { wrapWslCommandProcess } from '../execution/wsl-command-channel'
import { WSL_COMMAND_LOOP_ARGV0, WSL_COMMAND_LOOP_SCRIPT } from '../execution/wsl-command-loop'
import { createWslCommandLoopPool } from '../execution/wsl-command-loop-pool'
import { uploadDirectoryIntoWsl, wslGuestSourcePath } from '../filesystem/wsl-directory-upload'
import {
  resolveWslExecutablePath,
  resolveWslExecutablePathAsync
} from '../execution/wsl-executable-path'
import {
  noteWslDistroLaunched,
  noteWslDistroMayHaveStopped
} from '../discovery/wsl-background-distro-gate'
import { readWslDistroRegistryIdShared } from '../discovery/wsl-distro-registry-id'
import { MIOD_WSL_DISTRO_GUID_ENV } from '../../../shared/remote-runtime/serve-supervisor/miod-server-launch-env'
import {
  MIOD_IDLE_TIMEOUT_ENV,
  WSL_MIOD_IDLE_EXIT_TIMEOUT_MS
} from '../../../shared/remote-runtime/miod-lifecycle/miod-idle-exit'
import type { WslMiodHostTarget } from './wsl-miod-host-target'
import { pinnedWslHostLinuxUser } from './wsl-miod-host-user'
import { isNoBootRefusal } from './wsl-miod-connection-errors'

export type WslMiodHostTransport = MiodHostTransport & {
  getTarget(): WslMiodHostTarget
  /** Checks before every wsl.exe starts; `prove` runs before async command setup. Returns its unregister. */
  gateSpawns(check: () => void, prove: () => Promise<void>): () => void
  /** Ends the idle command loops now instead of after their idle timeout. */
  dispose(): void
}

type WslMiodHostTransportOptions = {
  target: WslMiodHostTarget
  /** Test seam; production spawns through process-host. */
  spawn?: PipedProcessSpawner
  /** Default tar beat /mnt copy on win-lowspec (0.97s vs 1.6s/20MB); guest-mount opts into direct reads when visible. */
  uploadSource?: 'tar' | 'guest-mount'
  /** Test seam: false runs every command on its own wsl.exe. */
  commandLoops?: boolean
  /** Test seam; production shares the deploy's own registry read (no extra reg.exe). */
  readDistroRegistryId?: (distro: string) => Promise<string | null>
  /** Overrides the host's pinned account; null runs as the distro's default user. */
  user?: string | null
  /** Once aborted, no wsl.exe starts and running ones end, so a late step can't boot a stopped distro. */
  signal?: AbortSignal
}

/** Reuse loops for stdin-free probes; stdin consumers get dedicated wsl.exe children. WSL is a Linux host without SFTP, so transfers use exec. */
export function createWslMiodHostTransport(
  options: WslMiodHostTransportOptions
): WslMiodHostTransport {
  return buildWslMiodHostTransport(options, () => ({
    program: resolveWslExecutablePath(),
    cwd: resolveWslInteropSpawnCwd()
  }))
}

/** Pre-resolves wsl.exe and spawn cwd off the event loop at an existing async boundary. */
export async function createWslMiodHostTransportAsync(
  options: WslMiodHostTransportOptions
): Promise<WslMiodHostTransport> {
  const [program, cwd] = await Promise.all([
    resolveWslExecutablePathAsync(),
    resolveWslInteropSpawnCwdAsync()
  ])
  return buildWslMiodHostTransport(options, () => ({ program, cwd }))
}

function buildWslMiodHostTransport(
  options: WslMiodHostTransportOptions,
  resolveLaunch: () => { program: string; cwd: string | undefined }
): WslMiodHostTransport {
  const spawn = options.spawn ?? spawnProcess
  const { target } = options
  const spawnChecks = new Set<() => void>()
  const spawnProofs = new Set<() => Promise<void>>()
  const checkSpawnGates = (): void => {
    for (const check of spawnChecks) {
      check()
    }
  }
  const proveSpawnGates = async (): Promise<void> => {
    for (const prove of spawnProofs) {
      await prove()
    }
  }
  const spawnWsl = (shellArgs: string[]) => {
    checkSpawnGates()
    const { program, cwd } = resolveLaunch()
    const args = buildWslExecArgs(target.distro, shellArgs, {
      user:
        options.user === null ? undefined : (options.user ?? pinnedWslHostLinuxUser(target.distro))
    })
    if (commandLineLength([program, ...args]) > MAX_COMMAND_LINE_CHARS) {
      throw new Error('WSL command exceeds the Windows command-line limit')
    }
    const child = spawn({
      program,
      args,
      cwd,
      // Request UTF-8 for wsl.exe's own errors; default is UTF-16LE.
      env: { ...process.env, WSL_UTF8: '1' }
    })
    // Any launch starts the distro, so an older "stopped" read no longer answers: a user act's
    // connect is never refused its own bridges by the read taken before it booted the distro.
    noteWslDistroLaunched(target.distro)
    return child
  }
  const loops =
    options.commandLoops === false
      ? null
      : createWslCommandLoopPool({
          spawnLoop: (marker) =>
            spawnWsl(['sh', '-c', WSL_COMMAND_LOOP_SCRIPT, WSL_COMMAND_LOOP_ARGV0, marker]),
          // A gated transport's loop ending unasked may be a terminate; make its fallback prove
          // the distro runs. A user's transport notes nothing: its next wsl.exe may boot it anyway.
          onUnrequestedLoopExit: () => {
            if (spawnChecks.size > 0) {
              noteWslDistroMayHaveStopped(target.distro)
            }
          },
          spawnRefused: (error) =>
            isNoBootRefusal(error) || (error instanceof Error && error.name === 'AbortError')
        })
  // A fence runs before every guest command of a derived transport; the loops stay shared.
  const build = (fence: string | null): WslMiodHostTransport => {
    const fenced = (command: string): string => (fence ? `${fence} ${command}` : command)
    const transport: WslMiodHostTransport = {
      // wrapCommand is SSH-only; WSL starts sh directly without a login shell.
      async exec(command: string, execOptions?: SshExecOptions): Promise<RemoteCommandChannel> {
        if (execOptions?.signal?.aborted || options.signal?.aborted) {
          throw createSshOperationAbortError()
        }
        await proveSpawnGates()
        const child = spawnWsl(['sh', '-c', fenced(command)])
        const channel = wrapWslCommandProcess(child)
        const endOnAbort = (): void => {
          channel.destroy(createSshOperationAbortError())
        }
        options.signal?.addEventListener('abort', endOnAbort, { once: true })
        channel.once('close', () => options.signal?.removeEventListener('abort', endOnAbort))
        // Reject spawn failure while opening the channel, matching SSH, rather than as a later stream error.
        const spawnError = (error: Error): void => {
          channel.destroy(error)
        }
        channel.on('error', spawnError)
        try {
          await once(child, 'spawn')
        } finally {
          channel.off('error', spawnError)
        }
        return channel
      },
      async execWithClosedStdin(command, execOptions) {
        await proveSpawnGates()
        return (
          (await loops?.run(fenced(command), execOptions?.signal)) ??
          transport.exec(command, execOptions)
        )
      },
      // The base transport owns the loops; a fenced one shares them.
      dispose: () => (fence ? undefined : loops?.dispose()),
      withCommandFence: (next) => build(next),
      // Without systemd, nohup children die with wsl.exe; launch miod in a new session.
      miodLaunchDetach: 'setsid',
      // D1b-2: bind launches to the registration the guest cannot read itself.
      // An idle miod alone keeps the distro running, so it exits sooner here than on SSH.
      miodLaunchEnv: async () => {
        const id = await (options.readDistroRegistryId ?? readWslDistroRegistryIdShared)(
          target.distro
        )
        return [
          ...(id ? [[MIOD_WSL_DISTRO_GUID_ENV, id] as const] : []),
          [MIOD_IDLE_TIMEOUT_ENV, String(WSL_MIOD_IDLE_EXIT_TIMEOUT_MS)]
        ]
      },
      gateSpawns: (check, prove) => {
        spawnChecks.add(check)
        spawnProofs.add(prove)
        return () => {
          spawnChecks.delete(check)
          spawnProofs.delete(prove)
        }
      },
      usesSystemSshTransport: () => false,
      // One transport, one wsl.exe lane: nothing underneath is ever replaced.
      getConnectGeneration: () => 0,
      getTarget: () => target,
      writeFile: (remotePath, contents, fileOptions) =>
        writeStringViaExecStdin(transport, remotePath, contents, { signal: fileOptions?.signal }),
      uploadDirectory: (localDir, remoteDir, fileOptions) =>
        uploadDirectoryIntoWsl(
          transport,
          localDir,
          options.uploadSource === 'guest-mount'
            ? wslGuestSourcePath(localDir, target.distro)
            : null,
          remoteDir,
          { signal: fileOptions?.signal }
        )
    }
    return transport
  }
  return build(null)
}

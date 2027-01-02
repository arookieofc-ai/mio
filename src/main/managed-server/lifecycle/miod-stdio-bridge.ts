import { StringDecoder } from 'node:string_decoder'
import {
  MiodHostUnsupportedError,
  MiodStdioBridgeUnavailableError
} from '../../miod/diagnostics/miod-host-unavailable'
import { resolveMiodRemoteContext } from '../install/miod-remote-context'
import { miodWindowsHomeOpCommand } from '../install/miod-remote-windows-node'
import {
  miodBashStdioBridgeCommand,
  miodPosixStdioBridgeCommand,
  type MiodStdioBridgeMode
} from './miod-stdio-bridge-script'
import { MiodStdioBridgeDecoder, type MiodStdioBridgeSignal } from './miod-stdio-bridge-stream'
import { isWslMiodHostTarget, type MiodHostTransport } from '../install/miod-host-transport'
import type { RemoteCommandChannel } from '../install/remote-install-transport'
import { closeForwardChannelQuietly } from '../../ssh/port-forwarding/ssh-port-forward-provider'
import { isWindowsRemoteHost } from '../../ssh/remote-host/ssh-remote-platform'
import { detectRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform-detection'

export type MiodStdioBridge = {
  command: string
  mode: MiodStdioBridgeMode
  wrapCommand: boolean
}

const MIOD_STDIO_BRIDGE_CHECK_TIMEOUT_MS = 20_000
const MAX_STDERR_TAIL_CHARS = 2_000
// POSIX shells and cmd.exe report a command they cannot find with these.
const COMMAND_NOT_FOUND_EXITS: ReadonlySet<number | null> = new Set([127, 9009])

export async function resolveMiodStdioBridge(
  conn: MiodHostTransport,
  port: number
): Promise<MiodStdioBridge> {
  // WSL deploy already proved a POSIX Linux host; avoid redundant probing.
  if (isWslMiodHostTarget(conn.getTarget())) {
    return { command: miodBashStdioBridgeCommand(port), mode: 'raw', wrapCommand: true }
  }
  const host = await detectRemoteHostPlatform(conn)
  if (!host) {
    throw new MiodHostUnsupportedError('Mio’s server doesn’t support this SSH host’s platform.')
  }
  if (!isWindowsRemoteHost(host)) {
    return { command: miodPosixStdioBridgeCommand(port), mode: 'raw', wrapCommand: true }
  }
  const target = conn.getTarget()
  // Stage this client's pinned node.exe/script because app updates may change them.
  const context = await resolveMiodRemoteContext(target, conn, undefined, host)
  return {
    command: miodWindowsHomeOpCommand(host, context.remoteHome, 'stdio-bridge', [String(port)]),
    mode: 'base64',
    wrapCommand: host.commandDialect !== 'powershell'
  }
}

export function openMiodStdioBridgeChannel(
  conn: MiodHostTransport,
  bridge: MiodStdioBridge
): Promise<RemoteCommandChannel> {
  return conn.exec(bridge.command, { wrapCommand: bridge.wrapCommand })
}

/** Any sentinel proves the bridge executable, even if miod refuses connection. Only reported command-not-found proves permanent unsupported status; other failures stay unverifiable. */
export async function checkMiodStdioBridge(
  conn: MiodHostTransport,
  bridge: MiodStdioBridge,
  timeoutMs = MIOD_STDIO_BRIDGE_CHECK_TIMEOUT_MS
): Promise<'running' | 'unverifiable'> {
  let channel: RemoteCommandChannel
  try {
    channel = await openMiodStdioBridgeChannel(conn, bridge)
  } catch {
    return 'unverifiable'
  }
  const decoder = new MiodStdioBridgeDecoder(bridge.mode)
  let stderr = ''
  const stderrDecoder = new StringDecoder('utf8')
  let exitCode: number | null = null
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => settle('unverifiable'), timeoutMs)
    function settle(verdict: 'running' | 'unverifiable' | Error): void {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      closeForwardChannelQuietly(channel)
      decoder.destroy()
      if (verdict instanceof Error) {
        reject(verdict)
      } else {
        resolve(verdict)
      }
    }
    const unavailable = (detail: string): Error =>
      new MiodStdioBridgeUnavailableError(
        `The SSH host could not run the stdio bridge for this host’s Mio server: ${detail}`
      )
    decoder.on('signal', (signal: MiodStdioBridgeSignal) => {
      settle(signal === 'no-node' ? unavailable('no pinned Node runtime') : 'running')
    })
    decoder.on('error', () => settle('unverifiable'))
    decoder.resume()
    channel.pipe(decoder)
    channel.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + stderrDecoder.write(chunk)).slice(-MAX_STDERR_TAIL_CHARS)
    })
    channel.on('exit', (code: unknown) => {
      exitCode = typeof code === 'number' ? code : null
    })
    channel.on('close', () => {
      stderr += stderrDecoder.end()
      // Only command-not-found is permanent; lost channels or interrupted script/runtime execution prove nothing.
      settle(
        COMMAND_NOT_FOUND_EXITS.has(exitCode)
          ? unavailable(`exit ${exitCode}${stderr.trim() ? `: ${stderr.trim()}` : ''}`)
          : 'unverifiable'
      )
    })
    channel.on('error', () => settle('unverifiable'))
  })
}

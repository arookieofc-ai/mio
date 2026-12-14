// Redirect detached candidate stdout to its version directory so readiness does not hold SSH open.
import type { MiodLaunchEnvEntry } from './miod-host-transport'
import {
  MIOD_LAUNCHER_FILENAME,
  MIOD_SERVER_ENTRY_FILENAME
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  remoteBasename,
  remoteDirname,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import { RELAY_REMOTE_DIR } from './remote-install-root'
import { MIOD_WSL_HOST_ENV } from '../../../shared/remote-runtime/serve-supervisor/miod-server-launch-env'
import {
  assertPosixMiodHost as assertPosixHost,
  MIOD_LOG_FILENAME,
  MIOD_PID_FILENAME,
  MIOD_LAUNCH_MACHINE_COMMAND,
  MIOD_PID_MACHINE_FILENAME,
  MIOD_READINESS_FILENAME,
  MIOD_READINESS_MAX_BYTES,
  posixProcessAliveShellFunction,
  posixProcessArgsShellFunction
} from './miod-remote-host-support'
import {
  posixSlotProcessScanShellFunction,
  writeMiodPidAtomicallyCommand
} from './miod-remote-pid-marker'
import type { ServeReadiness } from '../../server/serve-readiness'
import { selectMiodSlotRuntimeCommand } from './miod-remote-runtime'
import { MIOD_STOP_REQUEST_FILENAME } from '../../../shared/remote-runtime/miod-lifecycle/miod-stop-request'
import { miodWindowsSlotOpCommand } from './miod-remote-windows-node'
import {
  captureMiodLaunchSshSessionCommand,
  recordsMiodLaunchSshSession,
  writeMiodLaunchSshSessionCommand
} from './miod-launch-ssh-session'
import {
  MIOD_E2E_IDLE_TIMEOUT_ENV,
  readMiodE2EIdleTimeoutMs
} from '../../../shared/remote-runtime/miod-lifecycle/miod-idle-exit'
import { MIOD_MANAGED_ACTIVATION_ROOT_ENV } from '../../../shared/remote-runtime/serve-supervisor/miod-managed-launch-env'

export type MiodLaunchSpec = {
  remoteInstallDir: string
  nodePath: string
  fullVersion: string
  /** Shared across versions; rollback requires a snapshot. */
  userDataDir: string
  bindHost: string
  port: number
  /** Shared activation fence; managed SSH launches may idle out. */
  activationRoot: string
}

/** Older miod versions ignore these launch variables. */
export function miodManagedLaunchEnv(
  spec: MiodLaunchSpec,
  env: NodeJS.ProcessEnv = process.env
): [string, string][] {
  const e2eTimeout = readMiodE2EIdleTimeoutMs(env)
  return [
    [MIOD_MANAGED_ACTIVATION_ROOT_ENV, spec.activationRoot],
    ...(e2eTimeout === null
      ? []
      : [[MIOD_E2E_IDLE_TIMEOUT_ENV, String(e2eTimeout)] satisfies [string, string]])
  ]
}

/** WSL without systemd kills nohup children with wsl.exe --exec; use a separate session. */
export type MiodLaunchDetach = 'nohup' | 'setsid'

const MIOD_SETSID_PID_WAIT_TRIES = 100

/** Halving V8's 16 MB semi-spaces saves ~30 MB idle RSS; a CLI flag because the heap cannot be resized later. */
export const MIOD_RUNTIME_V8_FLAGS = '--max-semi-space-size=8'

/** Pass bind explicitly so launch policy cannot change with installed-version defaults. */
export function miodLaunchCommand(
  host: RemoteHostPlatform,
  spec: MiodLaunchSpec,
  detach: MiodLaunchDetach = 'nohup',
  hostEnv: readonly MiodLaunchEnvEntry[] = []
): string {
  assertPosixHost(host)
  const dir = quotePosixShell(spec.remoteInstallDir)
  // Relative artifact paths reduce command size; every use follows the same-shell cd.
  const readiness = quotePosixShell(MIOD_READINESS_FILENAME)
  const log = quotePosixShell(MIOD_LOG_FILENAME)
  // PID writes run outside nohup’s backgrounded cd; reuse one absolute path to stay within command budgets.
  const pidFile = '"$miod_pid"'
  // Liveness matches runtime argv against the absolute entry path.
  const entry = quotePosixShell(joinRemotePath(host, spec.remoteInstallDir, MIOD_LAUNCHER_FILENAME))
  const baseDir = remoteDirname(spec.remoteInstallDir.replace(/\/+$/u, ''), host)
  // Tighten only the managed root, never an unrelated custom-slot parent.
  const privateDirs = [
    ...(remoteBasename(baseDir, host) === RELAY_REMOTE_DIR ? [baseDir] : []),
    spec.remoteInstallDir
  ]
  // Capture in the launching shell; detached subshell variables do not return here.
  const recordSession = detach === 'nohup' && recordsMiodLaunchSshSession(host)
  const launchEnv = [
    `MIO_VERSION=${quotePosixShell(spec.fullVersion)}`,
    `MIO_USER_DATA=${quotePosixShell(spec.userDataDir)}`,
    ...miodManagedLaunchEnv(spec).map(([name, value]) => `${name}=${quotePosixShell(value)}`)
  ]
  return [
    `miod_pid=${quotePosixShell(joinRemotePath(host, spec.remoteInstallDir, MIOD_PID_FILENAME))};`,
    // Record the launching machine before detaching; absent boot identity leaves it unverified.
    `{ ${MIOD_LAUNCH_MACHINE_COMMAND};}>"$miod_pid${MIOD_PID_MACHINE_FILENAME.slice(MIOD_PID_FILENAME.length)}" 2>/dev/null;`,
    ...(recordSession ? [captureMiodLaunchSshSessionCommand()] : []),
    // Preserve login umask for daemon children creating user files.
    'miod_login_umask=$(umask);',
    // Pairing-token artifacts need umask 077 from creation; semicolon also covers the external PID write.
    'umask 077;',
    // A failed write must not leave the previous run's PID to be judged instead (#51014). Not in the
    // && chain: nohup backgrounds that whole chain, where this would race the PID write below.
    `rm -f ${pidFile};`,
    // Tighten existing artifacts best-effort; umask cannot repair their modes.
    `{ chmod 700 ${privateDirs.map(quotePosixShell).join(' ')} 2>/dev/null || :; } &&`,
    `cd ${dir} &&`,
    `${selectMiodSlotRuntimeCommand(host, spec.remoteInstallDir, spec.nodePath)} &&`,
    // Truncate so relaunch cannot activate on the previous process’s readiness.
    `: > ${readiness} &&`,
    // Required: truncating redirects retain old file modes.
    `chmod 600 ${readiness} &&`,
    `{ chmod 600 ${pidFile} ${log} 2>/dev/null || :; } &&`,
    `rm -f ${quotePosixShell(MIOD_STOP_REQUEST_FILENAME)} &&`,
    ...(detach === 'setsid'
      ? setsidLaunchTail(entry, spec, readiness, log, pidFile, launchEnv, hostEnv)
      : [
          // Open redirects under 077 before restoring daemon login umask.
          '{ umask "$miod_login_umask" &&',
          ...launchEnv,
          // exec keeps $! equal to runtime PID; in-place launcher loading also preserves older clients’ argv checks.
          `exec nohup "$miod_runtime" $miod_runtime_flags ${MIOD_RUNTIME_V8_FLAGS} ${entry}`,
          `--json --bind ${quotePosixShell(spec.bindHost)} --port ${String(spec.port)};`,
          `} > ${readiness} 2>> ${log} < /dev/null &`,
          `${writeMiodPidAtomicallyCommand('$!', '$miod_pid')} &&`,
          ...(recordSession
            ? [`${writeMiodLaunchSshSessionCommand(host, spec.userDataDir)} &&`]
            : []),
          `cat ${pidFile}`
        ])
  ].join(' ')
}

/** setsid -f exits its parent, so the exec child records $$; BusyBox uses background setsid without -f. */
function setsidLaunchTail(
  entry: string,
  spec: MiodLaunchSpec,
  readiness: string,
  log: string,
  pidFile: string,
  launchEnv: readonly string[],
  hostEnv: readonly MiodLaunchEnvEntry[]
): string[] {
  return [
    ...launchEnv,
    // Only WSL setsid launches receive this marker.
    `${MIOD_WSL_HOST_ENV}=1`,
    ...hostEnv.map(launchEnvAssignment),
    'sh -c \'miod_detach() { if setsid -f true >/dev/null 2>&1; then setsid -f "$@"; ' +
      'else setsid "$@" & fi; }; miod_detach "$@"\' miod-detach',
    `sh -c '${writeMiodPidAtomicallyCommand('$$', '$1')} && umask "$2" && shift 2 && exec "$@"' miod-launch ${pidFile}`,
    '"$miod_login_umask"',
    `"$miod_runtime" $miod_runtime_flags ${MIOD_RUNTIME_V8_FLAGS} ${entry}`,
    `--json --bind ${quotePosixShell(spec.bindHost)} --port ${String(spec.port)}`,
    `> ${readiness} 2>> ${log} < /dev/null &&`,
    `miod_wait=0; while [ ! -s ${pidFile} ] && [ "$miod_wait" -lt ${MIOD_SETSID_PID_WAIT_TRIES} ];`,
    'do sleep 0.05; miod_wait=$((miod_wait + 1)); done;',
    `cat ${pidFile}`
  ]
}

function launchEnvAssignment([name, value, mode]: MiodLaunchEnvEntry): string {
  if (mode !== 'keep-existing') {
    return `${assertEnvName(name)}=${quotePosixShell(value)}`
  }
  // Inside "${NAME:-default}" quotes are literal, so only quote-free defaults are expressible.
  if (!/^[A-Za-z0-9._=:,/-]+$/.test(value)) {
    throw new Error(`miod_launch_env_default_invalid:${name}`)
  }
  return `${assertEnvName(name)}="\${${name}:-${value}}"`
}

function assertEnvName(name: string): string {
  if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) {
    throw new Error(`miod_launch_env_name_invalid:${name}`)
  }
  return name
}

export function readMiodReadinessCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  assertPosixHost(host)
  const readiness = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_READINESS_FILENAME))
  return `head -c ${MIOD_READINESS_MAX_BYTES + 1} ${readiness} 2>/dev/null || true`
}

/** LIVE/DEAD/UNKNOWN distinguish proven state from missing/denied identity probes.
 * No PID or readiness file means NEVER_LAUNCHED, which also proves this slot has no process. */
export function miodLivenessProbeCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  if (isWindowsRemoteHost(host)) {
    return miodWindowsSlotOpCommand(host, remoteInstallDir, 'liveness', [remoteInstallDir])
  }
  const pidFile = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_PID_FILENAME))
  const readiness = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_READINESS_FILENAME))
  const launcher = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_LAUNCHER_FILENAME))
  const server = quotePosixShell(joinRemotePath(host, remoteInstallDir, MIOD_SERVER_ENTRY_FILENAME))
  return [
    posixProcessAliveShellFunction({ refuseUnverifiable: true }),
    posixProcessArgsShellFunction(),
    // PID reuse needs argv identity; absent ps leaves conservative liveness checks to decide.
    `miod_launcher=${launcher}; miod_server=${server};`,
    // The probe's own shell, or the shell wrapping it, carries the slot paths in its argv; after a
    // restart either can hold the old PID. A shell elsewhere may be an older launcher's live parent.
    'miod_reused() { { [ "$1" = "$$" ] || [ "$1" = "$PPID" ]; } && return 0; ' +
      'args=$(miod_args "$1") && [ -n "$args" ] && ' +
      'case "$args" in *"$miod_launcher"* | *"$miod_server"*) return 1;; *) return 0;; esac; };',
    posixSlotProcessScanShellFunction(),
    `pid=$(cat ${pidFile} 2>/dev/null);`,
    'case "$pid" in',
    `"" ) if [ -e ${pidFile} ] || [ -e ${readiness} ]; then miod_unnamed; else echo ${MIOD_NEVER_LAUNCHED}; fi;;`,
    '*[!0-9]* ) miod_unnamed;;',
    '* ) if miod_reused "$pid"; then echo DEAD; elif miod_alive "$pid"; then echo LIVE; else echo DEAD; fi;;',
    'esac'
  ].join(' ')
}

export const MIOD_NEVER_LAUNCHED = 'NEVER_LAUNCHED'

export type MiodLiveness = 'LIVE' | 'DEAD' | 'UNKNOWN' | typeof MIOD_NEVER_LAUNCHED

export function parseMiodLiveness(output: string): MiodLiveness {
  const value = output.trim().split('\n').pop()?.trim()
  return value === 'LIVE' || value === 'DEAD' || value === MIOD_NEVER_LAUNCHED ? value : 'UNKNOWN'
}

/** Only DEAD/NEVER_LAUNCHED permit lifecycle changes; UNKNOWN proves nothing. */
export function miodLivenessProvenExited(liveness: MiodLiveness): boolean {
  return liveness === 'DEAD' || liveness === MIOD_NEVER_LAUNCHED
}

export function miodLivenessAnswerBlocksGc(output: string): boolean {
  return miodLivenessBlocksGc(parseMiodLiveness(output))
}

export function miodLivenessBlocksGc(liveness: MiodLiveness): boolean {
  return !miodLivenessProvenExited(liveness)
}

export type MiodReadinessParse =
  | { state: 'ready'; readiness: ServeReadiness }
  | { state: 'pending' }
  | { state: 'malformed'; reason: string }

/** Treat an unfinished last line as pending; polling can race a candidate stdout append. */
export function parseMiodReadinessOutput(raw: string): MiodReadinessParse {
  if (Buffer.byteLength(raw, 'utf8') > MIOD_READINESS_MAX_BYTES) {
    return { state: 'malformed', reason: 'readiness payload exceeds the 256 KiB limit' }
  }
  const lines = raw.split('\n')
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) {
      continue
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // Only an unterminated last line can recover from a partial write.
      return index === lines.length - 1
        ? { state: 'pending' }
        : { state: 'malformed', reason: 'readiness line is not valid JSON' }
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue
    }
    const payload = parsed as { type?: unknown }
    if (payload.type !== 'mio_server_ready') {
      return {
        state: 'malformed',
        reason: `expected an mio_server_ready line, got type=${JSON.stringify(payload.type)}`
      }
    }
    return { state: 'ready', readiness: toServeReadiness(payload as Record<string, unknown>) }
  }
  return { state: 'pending' }
}

function toServeReadiness(payload: Record<string, unknown>): ServeReadiness {
  return {
    runtimeId: typeof payload.runtimeId === 'string' ? payload.runtimeId : '',
    boundEndpoint: typeof payload.boundEndpoint === 'string' ? payload.boundEndpoint : null,
    advertisedEndpoint:
      typeof payload.advertisedEndpoint === 'string' ? payload.advertisedEndpoint : null,
    managedWslCliReconciliation:
      payload.managedWslCliReconciliation === 'pending' ||
      payload.managedWslCliReconciliation === 'failed'
        ? payload.managedWslCliReconciliation
        : 'settled',
    pairing: payload.pairing as ServeReadiness['pairing'],
    ...(payload.health ? { health: payload.health as ServeReadiness['health'] } : {})
  }
}

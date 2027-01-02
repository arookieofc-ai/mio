import { runProcess } from '@mio/process-host'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pathExists } from '../filesystem/path-exists'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { EmulatorError } from './emulator-errors'
import { materializeServeSimRuntime } from './serve-sim-runtime-materializer'

const EXEC_TIMEOUT_MS = 90_000
const MAC_OPEN_SHIM_DIR = join(tmpdir(), 'mio-serve-sim-open-shim')
const MAC_OPEN_SHIM_PATH = join(MAC_OPEN_SHIM_DIR, 'open')
const MAC_OPEN_SHIM = `#!/bin/sh
has_simulator_target=0
for arg in "$@"; do
  case "$arg" in
    Simulator|Simulator.app|com.apple.iphonesimulator|*Simulator.app*)
      has_simulator_target=1
      ;;
  esac
done
if [ "$has_simulator_target" = "1" ]; then
  /usr/bin/open -gj -a Simulator 2>/dev/null || /usr/bin/open "$@"
  exit 0
fi
exec /usr/bin/open "$@"
`

export type ServeSimExecutable = {
  command: string
  baseArgs: string[]
  usesElectronAsNode: boolean
}

async function ensureMacOpenShim(): Promise<string | null> {
  if (platform() !== 'darwin') {
    return null
  }
  try {
    await mkdir(MAC_OPEN_SHIM_DIR, { recursive: true })
    const current = await readFile(MAC_OPEN_SHIM_PATH, 'utf8').catch(() => '')
    if (current !== MAC_OPEN_SHIM) {
      await writeFile(MAC_OPEN_SHIM_PATH, MAC_OPEN_SHIM, { mode: 0o755 })
    }
    await chmod(MAC_OPEN_SHIM_PATH, 0o755)
    return MAC_OPEN_SHIM_DIR
  } catch {
    return null
  }
}

async function getServeSimEnv(executable: ServeSimExecutable): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = executable.usesElectronAsNode
    ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    : { ...process.env }
  const openShimDir = await ensureMacOpenShim()
  if (openShimDir) {
    // Why: serve-sim needs Simulator.app attached for display/rotation, but Mio embeds the stream.
    env.PATH = `${openShimDir}${delimiter}${env.PATH ?? ''}`
  }
  return env
}

let materializedServeSimPackageDir: Promise<string | null> | undefined

function resolveMaterializedServeSimPackageDir(bundledPackageDir: string): Promise<string | null> {
  if (materializedServeSimPackageDir !== undefined) {
    return materializedServeSimPackageDir
  }
  materializedServeSimPackageDir = materializeServeSimRuntime({
    bundledPackageDir,
    targetRootDir: join(getAppEnvironment().getPath('userData'), 'serve-sim-runtime'),
    version: getAppEnvironment().getVersion()
  }).then((dir) => {
    if (dir === null) {
      console.warn(
        '[serve-sim] runtime materialization failed; running from the app bundle ' +
          '(camera injection may hit Gatekeeper on quarantined installs)'
      )
    }
    return dir
  })
  return materializedServeSimPackageDir
}

export async function resolveServeSimExecutable(): Promise<ServeSimExecutable> {
  const bundledResourcesPath =
    process.resourcesPath ??
    (process.platform === 'darwin'
      ? join(getAppEnvironment().getPath('exe'), '..', '..', 'Resources')
      : join(getAppEnvironment().getPath('exe'), '..', 'resources'))
  // Prefer the legacy Resources/serve-sim path for already-installed bundles.
  for (const bundledPackageDir of [
    join(bundledResourcesPath, 'serve-sim'),
    join(bundledResourcesPath, 'node_modules', 'serve-sim')
  ]) {
    const bundledEntry = join(bundledPackageDir, 'dist', 'serve-sim.js')
    if (!(await pathExists(bundledEntry))) {
      continue
    }
    if (process.platform === 'darwin') {
      // Materialize an unquarantined copy so Gatekeeper accepts the injected simulator dylib.
      const materializedDir = await resolveMaterializedServeSimPackageDir(bundledPackageDir)
      if (materializedDir) {
        return {
          command: process.execPath,
          baseArgs: [join(materializedDir, 'dist', 'serve-sim.js')],
          usesElectronAsNode: true
        }
      }
    }
    return { command: process.execPath, baseArgs: [bundledEntry], usesElectronAsNode: true }
  }

  const nodeModulesPackageDir = join(getAppEnvironment().getAppPath(), 'node_modules', 'serve-sim')
  const nodeModulesEntry = join(nodeModulesPackageDir, 'dist', 'serve-sim.js')
  if (await pathExists(nodeModulesEntry)) {
    return { command: process.execPath, baseArgs: [nodeModulesEntry], usesElectronAsNode: true }
  }

  return { command: 'serve-sim', baseArgs: [], usesElectronAsNode: false }
}

// Why: `--kill [device]` has an optional value; a detached udid is dropped and serve-sim kills every stream.
export function serveSimKillArgs(udid: string): string[] {
  return [`--kill=${udid}`, '-q']
}

export function parseServeSimCommandArgs(input: string): string[] {
  const args: string[] = []
  let current = ''
  let inDouble = false
  let inSingle = false

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]
    if (char === '"' && !inSingle) {
      inDouble = !inDouble
    } else if (char === "'" && !inDouble) {
      inSingle = !inSingle
    } else if (char === ' ' && !inDouble && !inSingle) {
      if (current) {
        args.push(current)
        current = ''
      }
    } else {
      current += char
    }
  }
  if (current) {
    args.push(current)
  }
  return args
}

export function stripEmulatorTargetArgs(args: string[]): string[] {
  const stripped: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--device' || arg === '-d' || arg === '--emulator' || arg === '--worktree') {
      index += 1
      continue
    }
    if (
      arg.startsWith('--device=') ||
      arg.startsWith('-d=') ||
      arg.startsWith('--emulator=') ||
      arg.startsWith('--worktree=')
    ) {
      continue
    }
    stripped.push(arg)
  }
  return stripped
}

function serveSimFailureMessage(output: string): string {
  // Uncaught throws print serve-sim's minified source (every CLI message) first; keep the thrown error.
  const thrown = /^\w*Error: [\s\S]*?(?=^\s+at |^Node\.js v)/m.exec(output)
  return thrown?.[0].trim() || output.trim() || 'serve-sim command failed'
}

export async function execServeSimCommand(
  executable: ServeSimExecutable,
  args: string[],
  options?: { json?: boolean; timeoutMs?: number }
): Promise<unknown> {
  const timeout = options?.timeoutMs ?? EXEC_TIMEOUT_MS
  const finalArgs = [...args]
  if (options?.json && !finalArgs.includes('-q') && !finalArgs.includes('--quiet')) {
    finalArgs.push('-q')
  }

  let result
  try {
    result = await runProcess({
      program: executable.command,
      args: [...executable.baseArgs, ...finalArgs],
      env: await getServeSimEnv(executable),
      maxOutputBytes: 10 * 1024 * 1024,
      timeoutMs: timeout
    })
  } catch (error) {
    throw new EmulatorError(
      'emulator_error',
      error instanceof Error ? error.message : 'serve-sim command failed'
    )
  }
  if (result.code !== 0 || result.timedOut) {
    const message = serveSimFailureMessage(result.stdout || result.stderr)
    // Why: serve-sim also says "not running" for a missing camera helper; that needs its own message.
    if (/^no serve-sim server/im.test(message)) {
      throw new EmulatorError(
        'emulator_no_active',
        'No active emulator for this worktree — use mio emulator devices/attach or open the pane'
      )
    }
    throw new EmulatorError('emulator_error', message)
  }
  if (options?.json) {
    try {
      return JSON.parse(result.stdout)
    } catch {
      return result.stdout.trim()
    }
  }
  return result.stdout.trim()
}

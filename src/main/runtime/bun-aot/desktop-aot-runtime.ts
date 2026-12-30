import { createHash } from 'node:crypto'
import { lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type DesktopHelper = 'scanner' | 'daemon'
const WINDOW_MS = 10 * 60_000

export class HelperStartupCircuit {
  private readonly lastFailure = new Map<DesktopHelper, number>()
  private disabled = false

  get tripped(): boolean {
    return this.disabled
  }

  ready(role: DesktopHelper): void {
    this.lastFailure.delete(role)
  }

  failed(role: DesktopHelper, now = Date.now()): boolean {
    if (this.disabled) {
      return false
    }
    const previous = this.lastFailure.get(role)
    this.lastFailure.set(role, now)
    this.disabled = previous !== undefined && now >= previous && now - previous <= WINDOW_MS
    return this.disabled
  }
}

type DesktopRuntime = {
  program: string
  marker: string
  enrollment: 'opt_in' | 'rollout'
  circuit: HelperStartupCircuit
}

let runtime: DesktopRuntime | undefined

export function desktopHelperEnrollment(
  platform: NodeJS.Platform,
  profile: string,
  env: NodeJS.ProcessEnv
): DesktopRuntime['enrollment'] | undefined {
  if (
    (platform !== 'darwin' && platform !== 'linux') ||
    env.MIO_TAURI_PACKAGED !== '1' ||
    env.MIO_DISABLE_BUN_AOT_RUNTIME === '1' ||
    env.MIO_BUN_AOT_RUNTIME === '0'
  ) {
    return undefined
  }
  if (env.MIO_BUN_AOT_RUNTIME === '1') {
    return 'opt_in'
  }
  const bucket = createHash('sha256').update(profile).digest().readUInt32BE() % 100
  return bucket < 50 ? 'rollout' : undefined
}

export async function initializeDesktopHelpers(
  installRoot: string,
  profile: string
): Promise<void> {
  runtime = undefined
  const enrollment = desktopHelperEnrollment(process.platform, profile, process.env)
  if (!enrollment) {
    return
  }
  const version = process.env.MIO_APP_VERSION
  if (!version || !/^[a-zA-Z0-9.+-]+$/.test(version)) {
    return
  }
  const program = join(installRoot, 'mio-runtime')
  const marker = join(profile, `bun-disabled-${version}`)
  const [binary, disabled] = await Promise.allSettled([lstat(program), lstat(marker)])
  if (binary.status !== 'fulfilled' || !binary.value.isFile() || !(binary.value.mode & 0o111)) {
    return
  }
  if (disabled.status === 'fulfilled') {
    return
  }
  const reason: unknown = disabled.reason
  if (!(reason instanceof Error) || !('code' in reason) || reason.code !== 'ENOENT') {
    return
  }
  runtime = { program, marker, enrollment, circuit: new HelperStartupCircuit() }
}

export function beginDesktopHelper(role: DesktopHelper) {
  const active = runtime
  if (!active || active.circuit.tripped) {
    return undefined
  }
  const start = performance.now()
  let settled = false
  return {
    program: active.program,
    ready() {
      if (settled) {
        return
      }
      settled = true
      active.circuit.ready(role)
    },
    failed(reason: string, exitCode?: number) {
      if (settled) {
        return
      }
      settled = true
      const tripped = active.circuit.failed(role)
      console.warn('[mio-runtime] helper fallback', {
        role,
        enrollment: active.enrollment,
        reason,
        exitCode,
        failureMs: Math.round(performance.now() - start),
        tripped
      })
      if (tripped) {
        void writeFile(active.marker, role, { flag: 'wx', mode: 0o600 }).catch(() => {
          // The in-memory circuit remains open on a read-only profile.
        })
      }
    }
  }
}

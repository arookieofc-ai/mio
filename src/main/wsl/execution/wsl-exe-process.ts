import { runProcess } from '@mio/process-host'
import type { ProcessResult, ProcessSpec } from '@mio/process-host/process-spec'
import { windowsSystem32Binary } from '@mio/process-host/windows-system-binary'
import { resolveWslInteropSpawnCwd } from './wsl-interop-spawn-directory'
import {
  runReadOnlyProbe,
  type ReadOnlyProbe,
  type ReadOnlyProbeResult
} from '../../git/command-runner/process-capture/windows-worker-probe'

export const WSL_PROBE_TIMEOUT_MS = 5000

type WslListRunner = (
  probe: ReadOnlyProbe,
  startAllowanceMs?: number
) => Promise<ReadOnlyProbeResult>

const LATE_ANSWER_MS = 1_000
let wslListRunner: WslListRunner | undefined

export function setWslListRunner(runner: WslListRunner | undefined): void {
  wslListRunner = runner
}

export async function runWslListProbe(
  probe: ReadOnlyProbe,
  startAllowanceMs?: number
): Promise<ProcessResult> {
  const result = await askWslList(probe, startAllowanceMs)
  const isLate = startAllowanceMs !== undefined && (result.sinceStartMs ?? 0) > LATE_ANSWER_MS
  return isLate ? askWslList(probe, startAllowanceMs) : result
}

async function askWslList(
  probe: ReadOnlyProbe,
  startAllowanceMs?: number
): Promise<ReadOnlyProbeResult> {
  const askedAt = performance.now()
  const result = await (wslListRunner
    ? wslListRunner(probe, startAllowanceMs)
    : runReadOnlyProbe(probe, startAllowanceMs))
  const maxAgeMs = startAllowanceMs === undefined ? Infinity : startAllowanceMs + probe.timeoutMs
  if (result.timedOut || performance.now() - askedAt > maxAgeMs) {
    throw new Error('wsl.exe timed out')
  }
  return result
}

export async function runWslExe(
  args: string[],
  env?: NodeJS.ProcessEnv,
  timeoutMs = WSL_PROBE_TIMEOUT_MS,
  run: (probe: ReadOnlyProbe) => Promise<ProcessResult> = (probe) => runProcess(probe)
): Promise<string> {
  return wslExeStdout(
    await run({
      ...wslExeProcessSpec(args, timeoutMs, env),
      timeoutMs,
      captureStdoutAsBytes: true
    })
  )
}

export function wslExeProcessSpec(
  args: readonly string[],
  timeoutMs: number,
  env?: NodeJS.ProcessEnv
): ProcessSpec {
  // Deleted inherited worktree cwd also produces ENOENT, which must not mean WSL is absent.
  return {
    program: windowsSystem32Binary('wsl.exe'),
    args,
    env,
    timeoutMs,
    cwd: resolveWslInteropSpawnCwd()
  }
}

export function wslExeFailure(result: ProcessResult): string | null {
  if (result.code === 0) {
    return null
  }
  return result.timedOut
    ? 'wsl.exe timed out'
    : `wsl.exe exited with ${result.code ?? result.signal}`
}

/** wsl.exe writes its lists as UTF-16LE even with WSL_UTF8 set; as UTF-8 they keep NUL bytes and lose names outside ASCII. */
export function decodeWslExeOutput(bytes: Buffer): string {
  return bytes.includes(0) ? bytes.toString('utf16le') : bytes.toString('utf8')
}

export function wslExeStdout(result: ProcessResult): string {
  const failure = wslExeFailure(result)
  if (failure) {
    throw new Error(failure)
  }
  return result.stdoutBytes ? decodeWslExeOutput(result.stdoutBytes) : result.stdout
}

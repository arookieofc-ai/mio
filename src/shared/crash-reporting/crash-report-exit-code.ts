import exitCodeNames from './crash-exit-code-names.json'
import type { CrashReportRecord } from './crash-reporting'
import { decodePosixWaitStatus, describePosixWaitStatus } from './posix-wait-status'

const WINDOWS_EXCEPTION_NAMES: Record<string, string> = exitCodeNames.windows

export function describeWindowsExitCode(exitCode: number): string {
  const hex = `0x${(exitCode >>> 0).toString(16).padStart(8, '0')}`
  const name = WINDOWS_EXCEPTION_NAMES[hex]
  return name ? `${hex} ${name}` : hex
}

type CrashExit = Pick<CrashReportRecord, 'exitCode' | 'platform' | 'reason'> & {
  processType?: string
}

export function describeCrashReportExit(report: CrashExit): string | null {
  const { exitCode, platform, reason, processType } = report
  if (exitCode == null || exitCode === 0 || reason === 'launch-failed') {
    return null
  }
  if (platform === 'win32') {
    return describeWindowsExitCode(exitCode)
  }
  // The native supervisor already extracts the exit code from the POSIX wait status.
  if (processType === 'node-runtime') {
    return null
  }
  const decoded = decodePosixWaitStatus(exitCode)
  return decoded ? describePosixWaitStatus(decoded) : null
}

export function formatCrashReportExitCode(report: CrashExit): string {
  if (report.exitCode == null) {
    return 'unknown'
  }
  const description = describeCrashReportExit(report)
  return description ? `${report.exitCode} (${description})` : String(report.exitCode)
}

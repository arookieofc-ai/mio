import type { CrashReportRecord } from './crash-reporting'
import { describeCrashReportExit, describeWindowsExitCode } from './crash-report-exit-code'

function cleanSignatureToken(value: unknown): string | null {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() || null : null
}

function formatSignatureExit(report: CrashReportRecord): string | null {
  const { exitCode, platform, details } = report
  const dump = cleanSignatureToken(details.minidumpExceptionCode)
  const exception =
    platform === 'win32' && dump && /^0x[0-9a-f]{1,8}$/i.test(dump)
      ? Number.parseInt(dump, 16)
      : null
  if (exitCode == null) {
    return exception === null ? dump : describeWindowsExitCode(exception)
  }
  const description = describeCrashReportExit(report)
  if (!description) {
    return `exit=${exitCode}`
  }
  if (exception !== null && exception !== exitCode >>> 0) {
    return `${description} | exception=${describeWindowsExitCode(exception)}`
  }
  return description
}

function formatSignatureLocation(details: CrashReportRecord['details']): string | null {
  const checkFile = cleanSignatureToken(details.minidumpCheckFile)
  if (checkFile) {
    const line = details.minidumpCheckLine
    return typeof line === 'number' && Number.isFinite(line) ? `${checkFile}:${line}` : checkFile
  }
  const moduleName = cleanSignatureToken(details.minidumpFaultingModule)
  const offset = cleanSignatureToken(details.minidumpFaultingModuleOffset)
  return moduleName && offset ? `${moduleName}+${offset}` : moduleName
}

export function appendCrashReportSignatureLines(lines: string[], report: CrashReportRecord): void {
  const { details } = report
  const signature = [
    cleanSignatureToken(report.reason) ?? 'unknown',
    formatSignatureExit(report),
    formatSignatureLocation(details),
    cleanSignatureToken(details.crashAttribution)
  ]
    .filter(Boolean)
    .join(' | ')
  lines.push(`Signature: ${signature}`)
  if (typeof details.minidumpCheckMessage === 'string') {
    lines.push(`Check failure: ${details.minidumpCheckMessage}`)
  }
  if (typeof details.minidumpFaultingModule === 'string') {
    const offset = details.minidumpFaultingModuleOffset
    const suffix = typeof offset === 'string' ? `+${offset}` : ''
    lines.push(`Faulting module: ${details.minidumpFaultingModule}${suffix}`)
  }
}

import { expect, it } from 'vitest'
import { formatCrashReportText, type CrashReportRecord } from './crash-reporting'

const report: CrashReportRecord = {
  id: 'report-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  status: 'pending',
  source: 'renderer',
  processType: 'renderer',
  reason: 'crashed',
  exitCode: null,
  appVersion: '0.0.0',
  platform: 'win32',
  osRelease: '10.0.0',
  arch: 'x64',
  electronVersion: '0.0.0',
  chromeVersion: '0.0.0',
  details: {}
}

it('redacts file URLs from previously captured reports before copying them', () => {
  const text = formatCrashReportText({
    ...report,
    reason: 'at app (file:///home/alice/main.js:2)',
    details: { source: '"file://server/My Docs/index.html"' }
  })
  expect(text).toContain('Reason: at app ([redacted-path])')
  expect(text).toContain('- source: [redacted-path]')
})

it('caps user notes without splitting an emoji that straddles the limit', () => {
  const text = formatCrashReportText(report, `${'a'.repeat(7_996)}\u{1F600}tail`)

  expect(text).toContain(`${'a'.repeat(7_996)}...`)
})

it('clamps oversized user notes without splitting an emoji when redaction shortens them', () => {
  const redactedPath = `/x/${'a'.repeat(12_000)} `
  const kept = 'b'.repeat(15_999 - redactedPath.length)
  const text = formatCrashReportText(report, `${redactedPath}${kept}\u{1F600}tail`)

  expect(text).toContain(`${kept}...`)
})

it('preserves the raw Windows exit and distinguishes a masked minidump exception', () => {
  const text = formatCrashReportText({
    ...report,
    exitCode: -36863,
    details: {
      minidumpExceptionCode: '0xc000012d',
      minidumpCheckFile: 'node.cc',
      minidumpCheckLine: 123,
      minidumpFaultingModule: 'Mio.exe'
    }
  })
  expect(text).toContain('Exit code: -36863 (0xffff7001 CRASHPAD_NO_DUMP_TIMEOUT)')
  expect(text).toContain(
    'Signature: crashed | 0xffff7001 CRASHPAD_NO_DUMP_TIMEOUT | exception=0xc000012d STATUS_COMMITMENT_LIMIT | node.cc:123'
  )
})

it('uses the Windows exception once for missing, signed and unsigned matching exits', () => {
  for (const exitCode of [null, -1073741819, 0xc0000005]) {
    const text = formatCrashReportText({
      ...report,
      exitCode,
      details: {
        minidumpExceptionCode: '0xC0000005',
        minidumpFaultingModule: 'Mio.exe',
        minidumpFaultingModuleOffset: '0x42',
        crashAttribution: 'concurrent-process-deaths'
      }
    })
    expect(text.split('\n')).toContain(
      'Signature: crashed | 0xc0000005 STATUS_ACCESS_VIOLATION | Mio.exe+0x42 | concurrent-process-deaths'
    )
  }
})

it('decodes Chromium wait statuses and retains plain supervisor and launch codes', () => {
  const posix = { ...report, platform: 'darwin', exitCode: 11 } as const
  expect(formatCrashReportText(posix)).toContain('Signature: crashed | SIGSEGV')
  expect(formatCrashReportText({ ...posix, processType: 'node-runtime' })).toContain(
    'Signature: crashed | exit=11'
  )
  expect(formatCrashReportText({ ...report, reason: 'launch-failed', exitCode: 18 })).toContain(
    'Signature: launch-failed | exit=18'
  )
})

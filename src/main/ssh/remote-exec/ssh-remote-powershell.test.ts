import { describe, expect, it } from 'vitest'
import { POWERSHELL_UTF8_OUTPUT_PREAMBLE } from '../../../shared/shell/launch/powershell-command-encoding'
import { powerShellCommand } from './ssh-remote-powershell'

const OVERSIZED_SCRIPT = `Write-Output '${'mio '.repeat(1_000)}'`

function decodedScript(command: string): string {
  const encoded = /-EncodedCommand (\S+)$/.exec(command)?.[1] ?? ''
  return Buffer.from(encoded, 'base64').toString('utf16le')
}

describe('powerShellCommand', () => {
  it('pins UTF-8 stdout on inline and compressed commands', () => {
    expect(decodedScript(powerShellCommand('exit 0'))).toBe(
      `${POWERSHELL_UTF8_OUTPUT_PREAMBLE}exit 0`
    )
    expect(
      decodedScript(powerShellCommand(OVERSIZED_SCRIPT)).startsWith(POWERSHELL_UTF8_OUTPUT_PREAMBLE)
    ).toBe(true)
  })
})

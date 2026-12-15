import { gzipSync } from 'node:zlib'
import {
  encodePowerShellCommand,
  POWERSHELL_UTF8_OUTPUT_PREAMBLE
} from '../../../shared/shell/launch/powershell-command-encoding'
import { CMD_EXE_COMMAND_LINE_MAX_CHARS } from '../../providers/shell-launch/windows/shell-args'

// Stock sshd reparses exec through cmd.exe; budget below its 8,191-character ceiling for the added /c wrapper.
const WINDOWS_REMOTE_COMMAND_LINE_BUDGET_CHARS = 8_000

/** Choose PowerShell 7 only after probing; stock Windows supplies 5.1, which mishandles redirected binary stdin. */
type WindowsPowerShellExecutable = 'powershell.exe' | 'pwsh.exe'

// Encoding protects DefaultShell reparsing; ExecutionPolicy Bypass is ineffective for inline code and adds EDR risk.
// INVARIANT: remote payloads must not load script files (.ps1/.psm1, dot-source or -File); execution policy gates those.
// If file loading becomes necessary, set process policy in-payload as buildWindowsStartupCommand does; never restore the CLI bypass switch.
export function powerShellCommand(
  script: string,
  executable: WindowsPowerShellExecutable = 'powershell.exe'
): string {
  const inline = encodedPowerShellCommand(script, executable)
  if (inline.length <= WINDOWS_REMOTE_COMMAND_LINE_BUDGET_CHARS) {
    return inline
  }
  // Gzip offsets UTF-16LE/base64 expansion enough to fit repetitive scripts under cmd's limit.
  const compressed = encodedPowerShellCommand(selfExtractingPowerShellScript(script), executable)
  if (compressed.length > WINDOWS_REMOTE_COMMAND_LINE_BUDGET_CHARS) {
    throw new Error(
      `Remote Windows command needs ${compressed.length} characters; Mio budgets ${WINDOWS_REMOTE_COMMAND_LINE_BUDGET_CHARS} for a line sshd hands to cmd.exe, which itself refuses more than ${CMD_EXE_COMMAND_LINE_MAX_CHARS}.`
    )
  }
  return compressed
}

function encodedPowerShellCommand(script: string, executable: WindowsPowerShellExecutable): string {
  const command = `${POWERSHELL_UTF8_OUTPUT_PREAMBLE}${script}`
  return `${executable} -NoProfile -NonInteractive -EncodedCommand ${encodePowerShellCommand(command)}`
}

/** Prefix bootstrap variables so payload scripts cannot shadow them. */
function selfExtractingPowerShellScript(script: string): string {
  const payload = gzipSync(Buffer.from(script, 'utf-8'), { level: 9 }).toString('base64')
  return [
    `$MioScriptBytes = [Convert]::FromBase64String('${payload}')`,
    '$MioScriptMemory = New-Object System.IO.MemoryStream -ArgumentList (,$MioScriptBytes)',
    '$MioScriptGzip = New-Object System.IO.Compression.GZipStream -ArgumentList $MioScriptMemory, ([System.IO.Compression.CompressionMode]::Decompress)',
    '$MioScriptReader = New-Object System.IO.StreamReader -ArgumentList $MioScriptGzip, ([System.Text.Encoding]::UTF8)',
    '$MioScriptText = $MioScriptReader.ReadToEnd()',
    '$MioScriptReader.Dispose()',
    'Invoke-Expression $MioScriptText'
  ].join('\n')
}

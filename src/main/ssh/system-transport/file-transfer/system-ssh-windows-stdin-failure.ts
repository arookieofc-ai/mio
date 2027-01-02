import { SystemSshCommandExitError } from '../system-ssh-operation-lifecycle'

/** Expose the host-side cause/remedy so users do not retry a network that cannot fix 5.1 stdin. */
export function explainWindowsPowerShellStdinFailure(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error)
  if (!/timed out/i.test(message)) {
    return error
  }
  return new Error(
    `${message}\nWindows PowerShell 5.1 can lose a redirected stdin permanently when a read finds it momentarily empty, so this write cannot be made reliable from the client. Enable the sftp subsystem on the host (sshd_config: "Subsystem sftp sftp-server.exe"), or install PowerShell 7, and Mio will use it automatically.`,
    { cause: error instanceof Error ? error : undefined }
  )
}

export function isPwshUnavailableError(error: unknown): boolean {
  if (!(error instanceof SystemSshCommandExitError)) {
    return false
  }
  // A complete missing-pwsh diagnostic establishes absence; paths and mixed errors do not.
  const stderr = error.stderr.trim()
  return (
    error.exitCode === 9009 ||
    /^'pwsh\.exe' is not recognized as an internal or external command(?:,\r?\noperable program or batch file\.)?$/i.test(
      stderr
    ) ||
    /^CommandNotFoundException:[ \t]*pwsh\.exe$/i.test(stderr) ||
    isPowerShellMissingPwshDiagnostic(stderr)
  )
}

function isPowerShellMissingPwshDiagnostic(stderr: string): boolean {
  // NormalView wraps physical lines; its localized prose and category template are not identifiers.
  const record = stderr.replace(/\r?\n/g, '')
  const sections =
    /^pwsh\.exe[ \t]*:[ \t]*([^+]+)\+[ \t]*pwsh\.exe([ \t]+-[^~]*?)\+[ \t]*~{8}[ \t]*\+[ \t]*CategoryInfo[ \t]*:[ \t]*([^+]+)\+[ \t]*FullyQualifiedErrorId[ \t]*:[ \t]*CommandNotFoundException[ \t]*$/.exec(
      record
    )
  if (!sections) {
    return false
  }
  const prelude = sections[1] ?? ''
  const source = sections[2] ?? ''
  const category = sections[3] ?? ''
  return (
    !/\b[\w.-]+\.exe[ \t]*:/.test(prelude) &&
    /^[ \t]+-NoProfile[ \t]+-NonInteractive[ \t]+-(?:Command[ \t]+exit|EncodedCommand[ \t]+[A-Za-z0-9+/=]+(?:[ \t]*\.{3})?)[ \t]*$/.test(
      source
    ) &&
    category.match(/(?<![\w./\\-])pwsh\.exe(?![\w./\\-])/g)?.length === 1 &&
    category.match(/\bString\b/g)?.length === 1 &&
    category.match(/\bCommandNotFoundException\b/g)?.length === 1
  )
}

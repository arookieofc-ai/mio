import { parseLineHashFragment, type LineHashLocation } from '../../file-links/file-link-location'
import { fileUriToFilesystemPath } from '../../file-links/file-uri-path'
import { parseWslUncPath } from '../../file-access/wsl-paths'
import { extractUncShareHost, isSameUncHost } from '../../file-access/unc-host'

export type TerminalFileUrlTarget = {
  filePath: string
  line: number | null
  column: number | null
}

export type TerminalFileUrlTargetOptions = {
  allowUncHost?: boolean
  /** Permit only this specific non-WSL UNC server (the workspace's own SMB host). */
  allowedUncHost?: string | null
}

/** Splits a trailing `#L<line>` fragment off a plain path; other `#` stay filename characters. */
export function splitPathLineHash(
  pathText: string
): ({ pathText: string } & LineHashLocation) | null {
  const hashIndex = pathText.lastIndexOf('#')
  const location = hashIndex > 0 ? parseLineHashFragment(pathText.slice(hashIndex)) : null
  return location ? { pathText: pathText.slice(0, hashIndex), ...location } : null
}

function parseUrlPathLineSuffix(
  pathname: string
): ({ suffixLength: number } & LineHashLocation) | null {
  const match = /^.+?(:(\d+)(?::(\d+))?)$/.exec(pathname)
  if (!match) {
    return null
  }
  return {
    suffixLength: match[1].length,
    line: Number(match[2]),
    column: match[3] ? Number(match[3]) : null
  }
}

export function resolveTerminalFileUrlTarget(
  parsed: URL,
  options: TerminalFileUrlTargetOptions = {}
): TerminalFileUrlTarget | null {
  const filePath = fileUriToFilesystemPath(parsed)
  if (!filePath) {
    return null
  }
  const uncHost = extractUncShareHost(filePath)
  const hasRemoteHostname = Boolean(parsed.hostname && parsed.hostname !== 'localhost')
  if ((hasRemoteHostname || uncHost !== null) && parseWslUncPath(filePath) === null) {
    const targetHost = uncHost ?? parsed.hostname
    const permitted =
      options.allowUncHost === true || isSameUncHost(targetHost, options.allowedUncHost)
    if (!permitted) {
      return null
    }
  }

  // Encoded colons belong to the filename; only a literal URL suffix denotes a location.
  const suffix = parseUrlPathLineSuffix(parsed.pathname)
  const suffixPath = suffix ? filePath.slice(0, -suffix.suffixLength) : ''
  const pathTarget =
    suffix && !suffixPath.endsWith('/') && !suffixPath.endsWith('\\')
      ? { filePath: suffixPath, line: suffix.line, column: suffix.column }
      : { filePath, line: null, column: null }
  const hashTarget = parseLineHashFragment(parsed.hash)
  // Why: a line-less fragment (`#L0`, overflow) must not hide a valid `:line(:col)` suffix.
  return hashTarget?.line == null ? pathTarget : { filePath: pathTarget.filePath, ...hashTarget }
}

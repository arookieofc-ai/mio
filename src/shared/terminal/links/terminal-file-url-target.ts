import {
  parseLineHashFragment,
  parseFileHrefLocation,
  type LineHashLocation
} from '../../file-links/file-link-location'
import { fileUriToFilesystemPath } from '../../file-links/file-uri-path'
import { parseWslUncPath } from '../../file-access/wsl-paths'
import { extractUncShareHost, isSameUncHost } from '../../file-access/unc-host'

export type TerminalFileUrlTarget = {
  rangeEnd?: LineHashLocation['rangeEnd']
  filePath: string
  line: number | null
  column: number | null
}

export type TerminalFileUrlTargetOptions = {
  allowUncHost?: boolean
  /** Permit only this specific non-WSL UNC server (the workspace's own SMB host). */
  allowedUncHost?: string | null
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

  const { pathText, ...suffix } = parseFileHrefLocation(parsed.pathname, filePath)
  const location = parseLineHashFragment(parsed.hash) ?? suffix
  return { filePath: pathText, ...location }
}

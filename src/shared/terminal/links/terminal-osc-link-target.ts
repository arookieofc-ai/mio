import { isWindowsAbsolutePathLike } from '../../file-access/cross-platform-path'
import { parseWslUncPath } from '../../file-access/wsl-paths'
import {
  extractUncShareHost,
  isDeviceNamespaceUncPath,
  isSameUncHost
} from '../../file-access/unc-host'
import {
  resolveTerminalFileUrlTarget,
  type TerminalFileUrlTarget
} from './terminal-file-url-target'
import { BARE_FILE_LOCATION_PATTERN, splitPathLineHash } from '../../file-links/file-link-location'
import { toParsedTerminalFileLink } from './terminal-file-link-detection-ranges'
import type { ParsedTerminalFileLink } from './terminal-links'

export type TerminalOscLinkTarget =
  | { kind: 'url'; url: string }
  | { kind: 'file-url'; target: TerminalFileUrlTarget }
  | { kind: 'path'; link: ParsedTerminalFileLink }

export type TerminalOscLinkTargetOptions = {
  /** URL parsing reads a drive letter as a scheme, so Windows hosts try the path reading first. */
  windowsPathsFirst: boolean
  fileLinksNamePaneHost?: boolean
  allowUncHost: boolean
  /** Permit only this specific non-WSL UNC server (the workspace's own SMB host). */
  allowedUncHost?: string | null
  /** This machine's hostname, which a file URL may name as a local target. */
  localHostname?: string | null
}

/** What an OSC 8 hyperlink's URI points at; callers resolve paths against their own cwd. */
export function classifyTerminalOscLinkTarget(
  rawText: string,
  options: TerminalOscLinkTargetOptions
): TerminalOscLinkTarget | null {
  // Why: a hyperlink names its whole target, so the path is taken as written, never detected in it.
  const pathTarget = (): TerminalOscLinkTarget | null => {
    if (rawText.includes('://') || isDeviceNamespaceUncPath(rawText)) {
      return null
    }
    const lineHash = splitPathLineHash(rawText)
    const text = lineHash?.pathText ?? rawText
    // Raw UNC paths in OSC 8 must respect the same external-host gate as file:// URLs; WSL stays allowed.
    if (/^[\\/]{2}/.test(text) && parseWslUncPath(text) === null) {
      const targetHost = extractUncShareHost(text)
      const permitted =
        options.allowUncHost ||
        (targetHost !== null && isSameUncHost(targetHost, options.allowedUncHost))
      if (!permitted) {
        return null
      }
    }
    const link = toParsedTerminalFileLink({ text, startIndex: 0, endIndex: text.length }, lineHash)
    return link ? { kind: 'path', link } : null
  }
  if (
    (options.windowsPathsFirst && isWindowsAbsolutePathLike(rawText)) ||
    BARE_FILE_LOCATION_PATTERN.test(rawText)
  ) {
    return pathTarget()
  }
  let parsed: URL
  try {
    parsed = new URL(rawText)
  } catch {
    return pathTarget()
  }
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
    return { kind: 'url', url: parsed.toString() }
  }
  if (parsed.protocol !== 'file:') {
    return null
  }
  // Codex emits the hostname it started with even after the pane's host has been renamed.
  if (options.fileLinksNamePaneHost && parsed.hostname) {
    parsed.hostname = ''
    if (!/^\/[^/\\]/.test(parsed.pathname) || /^\/(?:%2f|%5c|[a-z]:)/i.test(parsed.pathname)) {
      return null
    }
  }
  const target = resolveTerminalFileUrlTarget(parsed, {
    allowUncHost: options.allowUncHost,
    allowedUncHost: options.allowedUncHost,
    localHostname: options.localHostname
  })
  return target ? { kind: 'file-url', target } : null
}

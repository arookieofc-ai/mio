import { isWindowsAbsolutePathLike } from '../../file-access/cross-platform-path'
import {
  BARE_FILE_LOCATION_PATTERN,
  encodeLocalPathHashes,
  formatFileLinkLocation,
  fileLinkFragmentIndex,
  parseFileHrefLocation,
  parseFileLinkLocation,
  splitPathLineHash,
  parseLineHashFragment,
  type FileRangeEnd
} from '../../file-links/file-link-location'
import { fileUriToFilesystemPath } from '../../file-links/file-uri-path'
import { encodeWellFormedURIComponent } from '../../text/well-formed-uri-component'
import { decodeUriComponentOrOriginal as maybeDecodeHrefPath } from '../../text/decode-uri-component'

type ChatFileLocation = { line: number | null; column?: number; rangeEnd?: FileRangeEnd }
export type NativeChatHrefRoute =
  | { kind: 'web'; url: string }
  | ({ kind: 'file'; pathText: string; pathKind?: 'literal' } & ChatFileLocation)
  | { kind: 'none' }

const WEB_SCHEME_PATTERN = /^(?:https?|mailto):/i
const SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/
export const NATIVE_CHAT_FILE_HREF_PREFIX = '#mio-native-chat-file='
const NATIVE_CHAT_LITERAL_FILE_HREF_PREFIX = '#mio-native-chat-file-path='
const MAX_NATIVE_CHAT_FILE_HREF_DECODES = 4

/** Location text keeps reply parsing; known tool paths retain every filename character. */
export function createNativeChatFileHref(
  pathText: string,
  pathKind: 'location' | 'literal' = 'location'
): string {
  const prefix =
    pathKind === 'literal' ? NATIVE_CHAT_LITERAL_FILE_HREF_PREFIX : NATIVE_CHAT_FILE_HREF_PREFIX
  return `${prefix}${encodeWellFormedURIComponent(pathText)}`
}

function decodeNativeChatFileHref(
  href: string,
  prefix = NATIVE_CHAT_FILE_HREF_PREFIX
): string | null {
  if (!href.startsWith(prefix)) {
    return null
  }
  try {
    const decoded = decodeURIComponent(href.slice(prefix.length))
    if (prefix === NATIVE_CHAT_LITERAL_FILE_HREF_PREFIX) {
      return decoded || null
    }
    return decoded && !decoded.startsWith(NATIVE_CHAT_FILE_HREF_PREFIX) ? decoded : null
  } catch {
    return null
  }
}

function parseLineFragment(hash: string): ChatFileLocation {
  if (!hash) {
    return { line: null }
  }
  let decoded = hash
  try {
    decoded = decodeURIComponent(hash)
  } catch {}
  const match = /^(?:L|line-?)([1-9]\d*)\b/i.exec(decoded)
  const position = parseLineHashFragment(decoded)
  if (position) {
    return {
      line: position.line,
      ...(position.column ? { column: position.column } : {}),
      ...(position.rangeEnd ? { rangeEnd: position.rangeEnd } : {})
    }
  }
  const line = Number(match?.[1])
  return { line: Number.isSafeInteger(line) ? line : null }
}

function stripQueryAndHash(value: string): { pathText: string } & ChatFileLocation {
  const hashIndex = fileLinkFragmentIndex(value)
  const queryIndex = value.indexOf('?')
  const suffixIndex =
    hashIndex === -1 ? queryIndex : queryIndex === -1 ? hashIndex : Math.min(hashIndex, queryIndex)
  const pathText = suffixIndex === -1 ? value : value.slice(0, suffixIndex)
  const hash =
    hashIndex === -1
      ? ''
      : value.slice(hashIndex + 1, queryIndex > hashIndex ? queryIndex : undefined)
  return { pathText, ...parseLineFragment(hash) }
}

function needsLiteralHref(path: string) {
  return splitPathLineHash(path) !== null || parseFileLinkLocation(path)?.pathText !== path
}

function routePath(raw: string, pathText: string, position: ChatFileLocation): NativeChatHrefRoute {
  if (!pathText) {
    return { kind: 'none' }
  }
  if (position.line === null && !/%(?:3a|23)/i.test(raw)) {
    return { kind: 'file', pathText, line: null }
  }
  const suffix = parseFileHrefLocation(raw, pathText)
  const location =
    position.line !== null
      ? position
      : {
          line: suffix.line,
          ...(suffix.column ? { column: suffix.column } : {}),
          ...(suffix.rangeEnd ? { rangeEnd: suffix.rangeEnd } : {})
        }
  return {
    kind: 'file',
    pathText: suffix.pathText,
    ...location,
    ...(needsLiteralHref(suffix.pathText) ? { pathKind: 'literal' as const } : {})
  }
}

export function createNativeChatLocationHref(
  location: ChatFileLocation & { pathText: string; pathKind?: 'literal' }
) {
  if (location.pathKind !== 'literal' && !needsLiteralHref(location.pathText)) {
    return createNativeChatFileHref(formatFileLinkLocation(location))
  }
  const { pathText, line, column, rangeEnd } = location
  const start = line ? `#L${line}${column ? `C${column}` : ''}` : ''
  const end = rangeEnd ? `-L${rangeEnd.line}${rangeEnd.column ? `C${rangeEnd.column}` : ''}` : ''
  return createNativeChatFileHref(pathText, 'literal') + start + end
}

export function routeNativeChatHref(href: string | null | undefined): NativeChatHrefRoute {
  let trimmed = href?.trim()
  if (!trimmed) {
    return { kind: 'none' }
  }
  if (trimmed.startsWith(NATIVE_CHAT_LITERAL_FILE_HREF_PREFIX)) {
    const [literal, hash] = trimmed.slice(1).split('#')
    const pathText = decodeNativeChatFileHref(`#${literal}`, NATIVE_CHAT_LITERAL_FILE_HREF_PREFIX)
    return pathText
      ? { kind: 'file', pathText, ...parseLineFragment(hash ?? ''), pathKind: 'literal' }
      : { kind: 'none' }
  }
  let isLiteralFileLocation = false
  for (let depth = 0; depth < MAX_NATIVE_CHAT_FILE_HREF_DECODES; depth += 1) {
    const encodedFileHref = decodeNativeChatFileHref(trimmed)
    if (!encodedFileHref) {
      break
    }
    trimmed = encodedFileHref.trim()
    isLiteralFileLocation = true
  }
  if (!trimmed || trimmed.startsWith(NATIVE_CHAT_FILE_HREF_PREFIX)) {
    return { kind: 'none' }
  }
  if (isLiteralFileLocation) {
    // Why: `#`, `?` and `%XX` are legal filename characters, not URL syntax, in wrapped text.
    return { kind: 'file', pathText: trimmed, line: null }
  }
  if (trimmed.startsWith('#')) {
    return { kind: 'none' }
  }
  if (WEB_SCHEME_PATTERN.test(trimmed)) {
    return { kind: 'web', url: trimmed }
  }
  // Codex links files as `sandbox:/abs/path`; read it as the file: URL it names.
  if (/^sandbox:\/(?!\/)/i.test(trimmed)) {
    trimmed = `file://${trimmed.slice('sandbox:'.length)}`
  }
  if (/^file:/i.test(trimmed)) {
    let url: URL
    try {
      url = new URL(encodeLocalPathHashes(trimmed))
    } catch {
      return { kind: 'none' }
    }
    const pathText = fileUriToFilesystemPath(url)
    if (!pathText) {
      return { kind: 'none' }
    }
    return routePath(url.pathname, pathText, parseLineFragment(url.hash.slice(1)))
  }
  if (
    !isWindowsAbsolutePathLike(trimmed) &&
    !BARE_FILE_LOCATION_PATTERN.test(trimmed.split(/[?#]/, 1)[0]) &&
    SCHEME_PATTERN.test(trimmed)
  ) {
    return { kind: 'none' }
  }
  const { pathText, ...position } = stripQueryAndHash(trimmed)
  const decodedPathText = maybeDecodeHrefPath(pathText)
  return routePath(pathText, decodedPathText, position)
}

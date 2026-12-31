import { isWindowsUserAgent } from '@/app-shell/platform/user-agent-platform'

/** Two FNV-1a lanes produce a compact, stable owner authority. */
function ownerAuthority(ownerKey: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let index = 0; index < ownerKey.length; index += 1) {
    const code = ownerKey.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ code, 0x811c9dc5) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

const FILE_SCHEME = /^file:/i
const OWNED_SCHEME = 'vscode-remote'
const OWNED_SCHEME_PREFIX = /^vscode-remote:/i
const UNC_AUTHORITY_SUFFIX = '-unc'
const URI_PATTERN = /^(([^:/?#]+?):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?/
const HEX_ESCAPE_PATTERN = /(%[0-9A-Za-z][0-9A-Za-z])+/g
const ENCODE_RESERVED = new Map([
  [58, '%3A'],
  [47, '%2F'],
  [63, '%3F'],
  [35, '%23'],
  [91, '%5B'],
  [93, '%5D'],
  [64, '%40'],
  [33, '%21'],
  [36, '%24'],
  [38, '%26'],
  [39, '%27'],
  [40, '%28'],
  [41, '%29'],
  [42, '%2A'],
  [43, '%2B'],
  [44, '%2C'],
  [59, '%3B'],
  [61, '%3D'],
  [32, '%20']
])

type UriComponents = {
  scheme: string
  authority: string
  path: string
  query: string
  fragment: string
}
const EMPTY_URI: UriComponents = { scheme: '', authority: '', path: '', query: '', fragment: '' }

function isWindows(): boolean {
  if (typeof navigator !== 'undefined' && navigator.userAgent) {
    return isWindowsUserAgent(navigator.userAgent)
  }
  return typeof process !== 'undefined' && process.platform === 'win32'
}

// Why: Monaco URI.file folds Windows separators and drive paths, while URI.parse treats drive letters as schemes.
function fileUri(path: string): UriComponents {
  if (isWindows()) {
    path = path.replace(/\\/g, '/')
  }
  let authority = ''
  if (path.startsWith('//')) {
    const index = path.indexOf('/', 2)
    authority = index === -1 ? path.slice(2) : path.slice(2, index)
    path = index === -1 ? '/' : path.slice(index) || '/'
  }
  const normalized = path.startsWith('/') || path.startsWith('//') ? path : `/${path}`
  return { ...EMPTY_URI, scheme: 'file', authority, path: normalized }
}

function decodeUriComponentGraceful(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value.length > 3 ? value.slice(0, 3) + decodeUriComponentGraceful(value.slice(3)) : value
  }
}

function parseUri(value: string): UriComponents {
  const match = URI_PATTERN.exec(value)
  if (!match) {
    return EMPTY_URI
  }
  const decode = (part: string | undefined) =>
    part && part.includes('%')
      ? part.replace(HEX_ESCAPE_PATTERN, (escaped) => decodeUriComponentGraceful(escaped))
      : part || ''
  return {
    scheme: match[2] || '',
    authority: decode(match[4]),
    path: decode(match[5]),
    query: decode(match[7]),
    fragment: decode(match[9])
  }
}

function encodeUriComponentFast(value: string, isPath: boolean, isAuthority: boolean): string {
  let result: string | undefined
  let nativeEncodePos = -1
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    const unreserved =
      (code >= 97 && code <= 122) ||
      (code >= 65 && code <= 90) ||
      (code >= 48 && code <= 57) ||
      code === 45 ||
      code === 46 ||
      code === 95 ||
      code === 126 ||
      (isPath && code === 47) ||
      (isAuthority && (code === 91 || code === 93 || code === 58))
    if (unreserved) {
      if (nativeEncodePos !== -1) {
        result = (result ?? '') + encodeURIComponent(value.slice(nativeEncodePos, index))
        nativeEncodePos = -1
      }
      if (result !== undefined) {
        result += value[index]
      }
      continue
    }
    if (result === undefined) {
      result = value.slice(0, index)
    }
    const escaped = ENCODE_RESERVED.get(code)
    if (escaped !== undefined) {
      if (nativeEncodePos !== -1) {
        result += encodeURIComponent(value.slice(nativeEncodePos, index))
        nativeEncodePos = -1
      }
      result += escaped
    } else if (nativeEncodePos === -1) {
      nativeEncodePos = index
    }
  }
  if (nativeEncodePos !== -1) {
    result = (result ?? '') + encodeURIComponent(value.slice(nativeEncodePos))
  }
  return result ?? value
}

function encodeUriComponentMinimal(value: string): string {
  return value.replace(/[#?]/g, (char) => (char === '#' ? '%23' : '%3F'))
}

function formatUri(uri: UriComponents, skipEncoding = false): string {
  const encoder = !skipEncoding ? encodeUriComponentFast : encodeUriComponentMinimal
  let authority = uri.authority
  let path = uri.path
  let result = uri.scheme ? `${uri.scheme}:` : ''
  if (authority || uri.scheme === 'file') {
    result += '//'
  }
  if (authority) {
    let index = authority.indexOf('@')
    if (index !== -1) {
      const userinfo = authority.slice(0, index)
      authority = authority.slice(index + 1)
      index = userinfo.lastIndexOf(':')
      result +=
        index === -1
          ? encoder(userinfo, false, false)
          : `${encoder(userinfo.slice(0, index), false, false)}:${encoder(
              userinfo.slice(index + 1),
              false,
              true
            )}`
      result += '@'
    }
    authority = authority.toLowerCase()
    index = authority.lastIndexOf(':')
    result +=
      index === -1
        ? encoder(authority, false, true)
        : encoder(authority.slice(0, index), false, true) + authority.slice(index)
  }
  if (path) {
    if (path.length >= 3 && path[0] === '/' && path[2] === ':') {
      const code = path.charCodeAt(1)
      if (code >= 65 && code <= 90) {
        path = `/${String.fromCharCode(code + 32)}:${path.slice(3)}`
      }
    } else if (path.length >= 2 && path[1] === ':') {
      const code = path.charCodeAt(0)
      if (code >= 65 && code <= 90) {
        path = `${String.fromCharCode(code + 32)}:${path.slice(2)}`
      }
    }
    result += encoder(path, true, false)
  }
  if (uri.query) {
    result += `?${encoder(uri.query, false, false)}`
  }
  if (uri.fragment) {
    result += `#${skipEncoding ? uri.fragment : encoder(uri.fragment, false, false)}`
  }
  return result
}

function parsedToFsPath(uri: UriComponents): string {
  let value = uri.path
  if (uri.authority && uri.path.length > 1 && uri.scheme === 'file') {
    value = `//${uri.authority}${uri.path}`
  } else if (
    uri.path.charCodeAt(0) === 47 &&
    ((uri.path.charCodeAt(1) >= 65 && uri.path.charCodeAt(1) <= 90) ||
      (uri.path.charCodeAt(1) >= 97 && uri.path.charCodeAt(1) <= 122)) &&
    uri.path.charCodeAt(2) === 58
  ) {
    value = `${uri.path[1].toLowerCase()}${uri.path.slice(2)}`
  }
  return isWindows() ? value.replace(/\//g, '\\') : value
}

function ownedModelUri(ownerKey: string, path: string, unc: boolean): string {
  // Tag UNC identity in the authority; worker path normalization collapses //server and would conflate it with a local /server path.
  return formatUri({
    scheme: OWNED_SCHEME,
    authority: ownerAuthority(ownerKey) + (unc ? UNC_AUTHORITY_SUFFIX : ''),
    path,
    query: '',
    fragment: ''
  })
}

/** Use one round-trippable key for creation, lookup and ownership. */
export function toEditorModelUri(filePath: string, ownerKey = ''): string {
  if (OWNED_SCHEME_PREFIX.test(filePath)) {
    const owned = parseUri(filePath)
    return ownerKey
      ? ownedModelUri(ownerKey, owned.path, owned.authority.endsWith(UNC_AUTHORITY_SUFFIX))
      : formatUri(owned)
  }
  const parsed = FILE_SCHEME.test(filePath) ? parseUri(filePath) : fileUri(filePath)
  const local = fileUri(parsedToFsPath(parsed))
  if (!ownerKey) {
    return formatUri({ ...local, fragment: parsed.fragment })
  }
  // Reparse so Windows drive letters fold before owner paths are built.
  const folded = parseUri(formatUri(local))
  const unc = Boolean(folded.authority)
  return ownedModelUri(ownerKey, unc ? `/${folded.authority}${folded.path}` : folded.path, unc)
}

const LEGACY_TERMINAL_ATTRIBUTION_ENABLE_ENV_KEY = 'MIO_ENABLE_GIT_ATTRIBUTION'
const LEGACY_TERMINAL_ATTRIBUTION_BYPASS_ENV_KEY = 'MIO_ATTRIBUTION_BYPASS'

const LEGACY_SHIM_ROOT_DIR = 'mio-terminal-attribution'
export const LEGACY_TERMINAL_SHIM_ENV_KEYS = [
  'MIO_ENABLE_GIT_ATTRIBUTION',
  'MIO_GIT_COMMIT_TRAILER',
  'MIO_GH_PR_FOOTER',
  'MIO_GH_ISSUE_FOOTER',
  'MIO_ATTRIBUTION_SHIM_DIR',
  'MIO_REAL_GIT',
  'MIO_REAL_GH',
  LEGACY_TERMINAL_ATTRIBUTION_BYPASS_ENV_KEY
] as const
export const LEGACY_TERMINAL_SHIM_REMOTE_ENV_KEYS = [
  LEGACY_TERMINAL_ATTRIBUTION_ENABLE_ENV_KEY
] as const

// Preserve literal removal for paths containing PATH delimiters; also account for slash style and trailing separators.
function pathEntrySpellings(dir: string, windows: boolean): string[] {
  const base = stripTrailingSeparators(dir, windows)
  if (!base) {
    return [dir]
  }
  const spellings = new Set<string>([dir, base, `${base}/`])
  if (windows) {
    spellings.add(`${base}\\`)
  }
  return [...spellings]
}

// Keep .. lexical: collapsing through a symlink can erase a real PATH entry, and remote/WSL paths cannot be resolved locally.
export function isLegacyTerminalShimPathEntry(entry: string): boolean {
  // Remote Windows env can reach any host; recognize both slash styles in Mio's fixed layout.
  const normalized = stripTrailingSeparators(entry.replaceAll('\\', '/'), true).toLowerCase()
  return (
    normalized.endsWith(`/${LEGACY_SHIM_ROOT_DIR}/posix`) ||
    normalized.endsWith(`/${LEGACY_SHIM_ROOT_DIR}/win32`)
  )
}

// Strip repeated separators, but preserve POSIX backslashes as filename characters.
function stripTrailingSeparators(value: string, windows: boolean): string {
  return value.replace(windows ? /[\\/]+$/ : /\/+$/, '')
}

function namesCapturedShimDir(entry: string, shimDirs: string[], windows: boolean): boolean {
  const candidate = stripTrailingSeparators(entry, windows)
  return shimDirs.some((shimDir) => {
    const target = stripTrailingSeparators(shimDir, windows)
    return target
      ? windows
        ? candidate.toLowerCase() === target.toLowerCase()
        : candidate === target
      : false
  })
}

export function stripLegacyTerminalShimEnv(
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform
): void {
  const windows = platform === 'win32'
  const legacyKeySet = new Set(
    LEGACY_TERMINAL_SHIM_ENV_KEYS.map((key) => (windows ? key.toLowerCase() : key))
  )
  const shimDirKey = 'MIO_ATTRIBUTION_SHIM_DIR'.toLowerCase()
  const explicitShimDirs = Object.entries(env)
    .filter(([key]) =>
      windows ? key.toLowerCase() === shimDirKey : key === 'MIO_ATTRIBUTION_SHIM_DIR'
    )
    .map(([, value]) => value)
    .filter(Boolean)
  for (const key of Object.keys(env)) {
    if (windows ? legacyKeySet.has(key.toLowerCase()) : legacyKeySet.has(key)) {
      delete env[key]
    }
  }
  const delimiter = windows ? ';' : ':'
  const pathKeys = windows
    ? Object.keys(env).filter((key) => key.toLowerCase() === 'path')
    : ['PATH']
  for (const pathKey of pathKeys) {
    const current = env[pathKey]
    if (!current) {
      continue
    }
    const withoutExplicitDirs = explicitShimDirs.reduce(
      (pathValue, shimDir) =>
        pathEntrySpellings(shimDir, windows).reduce(
          (value, spelling) => removeLiteralPathEntry(value, spelling, delimiter, windows),
          pathValue
        ),
      current
    )
    const cleaned = withoutExplicitDirs
      .split(delimiter)
      .filter(
        (entry) =>
          entry &&
          !isLegacyTerminalShimPathEntry(entry) &&
          !namesCapturedShimDir(entry, explicitShimDirs, windows)
      )
      .join(delimiter)
    if (cleaned) {
      env[pathKey] = cleaned
    } else {
      delete env[pathKey]
    }
  }
}

function removeLiteralPathEntry(
  pathValue: string,
  entry: string,
  delimiter: string,
  caseInsensitive: boolean
): string {
  let result = pathValue
  const needle = caseInsensitive ? entry.toLowerCase() : entry
  let searchStart = 0
  for (;;) {
    const comparable = caseInsensitive ? result.toLowerCase() : result
    const index = comparable.indexOf(needle, searchStart)
    if (index === -1) {
      return result
    }
    const end = index + entry.length
    const startsAtBoundary = index === 0 || result[index - 1] === delimiter
    const endsAtBoundary = end === result.length || result[end] === delimiter
    if (!startsAtBoundary || !endsAtBoundary) {
      searchStart = index + 1
      continue
    }
    if (result[end] === delimiter) {
      result = result.slice(0, index) + result.slice(end + 1)
    } else if (index > 0) {
      result = result.slice(0, index - 1) + result.slice(end)
    } else {
      result = ''
    }
    searchStart = Math.max(0, index - 1)
  }
}

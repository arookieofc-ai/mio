/** Drive, UNC and long-path spellings the local Windows shell accepts. */
export function isWindowsAbsoluteShellPath(path: string): boolean {
  return /^[A-Za-z]:\\/.test(path) || path.startsWith('\\\\')
}

/**
 * Lexical dot-segment cleanup for absolute Windows shell paths, mirroring
 * node's win32.normalize for the spellings above. Symlinks still resolve at
 * open time, exactly like Electron's check-then-open race.
 */
export function normalizeWindowsShellPath(path: string): string {
  const unified = path.replace(/\//g, '\\')
  const unc = unified.startsWith('\\\\')
  if (!unc && !/^[A-Za-z]:\\/.test(unified)) {
    return unified
  }
  const prefix = unc ? '\\\\' : unified.slice(0, 3)
  const rest = unc ? unified.slice(2) : unified.slice(3)
  const segments: string[] = []
  for (const segment of rest.split('\\')) {
    if (segment === '' || segment === '.') {
      continue
    }
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return `${prefix}${segments.join('\\')}`
}

/** Lexical dot-segment cleanup for absolute POSIX shell paths. */
export function normalizePosixShellPath(path: string): string {
  const segments: string[] = []
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') {
      continue
    }
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return `/${segments.join('/')}`
}

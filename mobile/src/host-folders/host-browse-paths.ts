import type { FilesystemPathFlavor } from '../../../src/shared/file-access/filesystem-path-flavor'

const DRIVE_PATH_RE = /^[A-Za-z]:([\\/]|$)/
const UNC_ROOT_RE = /^([\\/]{2}[^\\/]+([\\/])[^\\/]+)(?=[\\/]|$)/

function uncPathParts(path: string) {
  return UNC_ROOT_RE.exec(path)
}

function normalizeWindowsBrowsePath(path: string): string {
  return path
    .replace(/[\\/]+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
}

export function areHostBrowsePathsEqual(
  left: string,
  right: string,
  pathFlavor: FilesystemPathFlavor
): boolean {
  return pathFlavor === 'win32'
    ? normalizeWindowsBrowsePath(left) === normalizeWindowsBrowsePath(right)
    : left === right
}

function parentDrivePath(path: string): string {
  if (path.length < 4 && DRIVE_PATH_RE.test(path)) {
    return '/'
  }
  const parent = path.replace(/[\\/]+[^\\/]+$/, '').replace(/\//g, '\\')
  return parent.length === 2
    ? `${parent.toUpperCase()}\\`
    : `${parent[0].toUpperCase()}${parent.slice(1)}`
}

// Paths on the host a browser lists, spelled as that host spells them (desktop's server browser, the phone's).
export function joinHostBrowsePath(
  resolvedPath: string,
  name: string,
  pathFlavor: FilesystemPathFlavor = 'posix'
): string {
  if (pathFlavor === 'win32') {
    if (resolvedPath === '/' && DRIVE_PATH_RE.test(name)) {
      return `${name[0].toUpperCase()}:\\`
    }
    if (DRIVE_PATH_RE.test(resolvedPath)) {
      return `${resolvedPath.replace(/[\\/]+$/, '')}\\${name}`
    }
    const unc = uncPathParts(resolvedPath)
    if (unc) {
      return `${resolvedPath.replace(/[\\/]+$/, '')}${unc[2]}${name}`
    }
  }
  return resolvedPath === '/' ? `/${name}` : `${resolvedPath}/${name}`
}

export function parentHostBrowsePath(
  path: string,
  pathFlavor: FilesystemPathFlavor = 'posix'
): string {
  if (pathFlavor === 'win32') {
    if (DRIVE_PATH_RE.test(path)) {
      return parentDrivePath(path)
    }
    const unc = uncPathParts(path)
    if (unc) {
      const lastSeparator = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
      return lastSeparator + 1 >= path.length
        ? path
        : path.slice(0, Math.max(unc[1].length + 1, lastSeparator))
    }
  }
  if (path === '/' || path === '') {
    return '/'
  }
  return path.replace(/\/[^/]+\/?$/, '') || '/'
}

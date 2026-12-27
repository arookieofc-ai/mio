import type { FilesystemPathFlavor } from '../../../src/shared/file-access/filesystem-path-flavor'
import { normalizeRuntimePathForComparison } from '../../../src/shared/file-access/cross-platform-path'

export type BrowsePathParts =
  | { kind: 'posix'; segments: string[] }
  | { kind: 'drive'; driveRoot: string; segments: string[] }
  | { kind: 'unc'; uncRoot: string; separator: '\\' | '/'; segments: string[] }

// Bare `M:` is a root here because forwarding it would be drive-relative.
const DRIVE_ANCHOR_RE = /^[A-Za-z]:([\\/]|$)/
const UNC_ROOT_RE = /^([\\/]{2})([^\\/]+)([\\/])([^\\/]+)(?=[\\/]|$)/

type UncRoot = { root: string; separator: '\\' | '/'; rootLength: number }

function parseUncRoot(p: string): UncRoot | null {
  const match = UNC_ROOT_RE.exec(p)
  if (!match) {
    return null
  }
  const separator = match[3]
  if (separator !== '\\' && separator !== '/') {
    return null
  }
  return { root: `${match[0]}${separator}`, separator, rootLength: match[0].length }
}

export function isDrivePath(p: string): boolean {
  return DRIVE_ANCHOR_RE.test(p)
}

export function isUncPath(p: string): boolean {
  return parseUncRoot(p) !== null
}

export function areHostBrowsePathsEqual(
  left: string,
  right: string,
  pathFlavor: FilesystemPathFlavor
): boolean {
  return pathFlavor === 'win32'
    ? normalizeRuntimePathForComparison(left) === normalizeRuntimePathForComparison(right)
    : left === right
}

export function isDriveRoot(p: string): boolean {
  return /^[A-Za-z]:[\\/]?$/.test(p)
}

export function driveRootOf(p: string): string {
  return `${p[0].toUpperCase()}:\\`
}

export function splitBrowsePath(
  p: string,
  pathFlavor: FilesystemPathFlavor = 'posix'
): BrowsePathParts {
  if (pathFlavor === 'win32' && isDrivePath(p)) {
    return {
      kind: 'drive',
      driveRoot: driveRootOf(p),
      segments: p.slice(2).split(/[\\/]/).filter(Boolean)
    }
  }
  if (pathFlavor === 'win32') {
    const uncRoot = parseUncRoot(p)
    if (uncRoot) {
      return {
        kind: 'unc',
        uncRoot: uncRoot.root,
        separator: uncRoot.separator,
        segments: p.slice(uncRoot.rootLength).split(/[\\/]/).filter(Boolean)
      }
    }
  }
  return { kind: 'posix', segments: p.split('/').filter(Boolean) }
}

// Backslash targets the remote Windows host regardless of the client's platform.
export function joinDrivePath(base: string, name: string): string {
  return `${base.replace(/[\\/]+$/, '')}\\${name}`
}

export function joinUncPath(base: string, name: string): string {
  const parts = splitBrowsePath(base, 'win32')
  if (parts.kind !== 'unc') {
    return base
  }
  const parent = parts.segments.length
    ? `${parts.segments.join(parts.separator)}${parts.separator}`
    : ''
  return `${parts.uncRoot}${parent}${name}`
}

// Up from a drive root returns to the host drive list.
export function parentOfDrivePath(p: string): string {
  if (isDriveRoot(p)) {
    return '/'
  }
  const parts = splitBrowsePath(p, 'win32')
  if (parts.kind !== 'drive') {
    return p
  }
  const parentSegments = parts.segments.slice(0, -1)
  return parentSegments.length === 0
    ? parts.driveRoot
    : `${parts.driveRoot}${parentSegments.join('\\')}`
}

export function parentOfUncPath(p: string): string {
  const parts = splitBrowsePath(p, 'win32')
  if (parts.kind !== 'unc') {
    return p
  }
  if (parts.segments.length === 0) {
    return p
  }
  const parentSegments = parts.segments.slice(0, -1)
  return `${parts.uncRoot}${parentSegments.join(parts.separator)}`
}

export function driveBreadcrumbPath(
  driveRoot: string,
  segments: string[],
  endIndex: number
): string {
  const kept = segments.slice(0, endIndex + 1)
  return kept.length === 0 ? driveRoot : `${driveRoot}${kept.join('\\')}`
}

// Paths on the host a browser lists, spelled as that host spells them (desktop's server browser, the phone's).
export function joinHostBrowsePath(
  resolvedPath: string,
  name: string,
  pathFlavor: FilesystemPathFlavor = 'posix'
): string {
  // Drive rows in a Windows host-root listing are already absolute (`M:\`).
  if (pathFlavor === 'win32' && resolvedPath === '/' && isDrivePath(name)) {
    return driveRootOf(name)
  }
  if (pathFlavor === 'win32' && isDrivePath(resolvedPath)) {
    return joinDrivePath(resolvedPath, name)
  }
  if (pathFlavor === 'win32' && isUncPath(resolvedPath)) {
    return joinUncPath(resolvedPath, name)
  }
  return resolvedPath === '/' ? `/${name}` : `${resolvedPath}/${name}`
}

export function parentHostBrowsePath(
  p: string,
  pathFlavor: FilesystemPathFlavor = 'posix'
): string {
  if (pathFlavor === 'win32' && isDrivePath(p)) {
    return parentOfDrivePath(p)
  }
  if (pathFlavor === 'win32' && isUncPath(p)) {
    return parentOfUncPath(p)
  }
  if (p === '/' || p === '') {
    return '/'
  }
  const parent = p.replace(/\/[^/]+\/?$/, '')
  return parent || '/'
}

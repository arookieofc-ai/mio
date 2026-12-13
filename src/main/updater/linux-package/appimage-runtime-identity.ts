import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import {
  MIO_PACKAGE_MARKER_MAX_BYTES,
  PACKAGE_TYPE_MARKER_MAX_BYTES,
  isInside,
  isMioCompiledOutputMarker,
  resolveAppImageRuntimePaths
} from './appimage-runtime-evidence'
import {
  inspectRegularFileNoFollow,
  openAppImageDescriptor,
  readExactAt,
  type AppImageDescriptor
} from './appimage-descriptor'

export type AppImageRuntimeIdentity = {
  appImagePath: string
}

export type OpenAppImageRuntimeIdentity = AppImageRuntimeIdentity & {
  descriptor: AppImageDescriptor
}

export type AppImageRuntimeIdentityInput = {
  platform?: NodeJS.Platform
  environment?: NodeJS.ProcessEnv
  execPath?: unknown
  resourcesPath?: unknown
}

function isExecutablePayloadFile(runtimeRoot: string, filePath: string): boolean {
  try {
    const canonicalPath = realpathSync(filePath)
    if (!isInside(runtimeRoot, canonicalPath)) {
      return false
    }
    return (
      inspectRegularFileNoFollow(canonicalPath, (_fd, stats) => (stats.mode & 0o111) !== 0) === true
    )
  } catch {
    return false
  }
}

function readPayloadMarker(
  runtimeRoot: string,
  markerPath: string,
  maxBytes: number
): string | null {
  try {
    const canonicalPath = realpathSync(markerPath)
    if (!isInside(runtimeRoot, canonicalPath)) {
      return null
    }
    return inspectRegularFileNoFollow(canonicalPath, (fd, stats) =>
      stats.size === 0 || stats.size > maxBytes
        ? null
        : (readExactAt(fd, stats.size)?.toString('utf8') ?? null)
    )
  } catch {
    return null
  }
}

function hasAppImagePackageEvidence(runtimeRoot: string, resourcesPath: string): boolean {
  const packageType = readPayloadMarker(
    runtimeRoot,
    join(resourcesPath, 'package-type'),
    PACKAGE_TYPE_MARKER_MAX_BYTES
  )
  if (packageType === 'AppImage') {
    return true
  }

  const content = readPayloadMarker(
    runtimeRoot,
    join(resourcesPath, 'app.asar.unpacked', 'out', 'package.json'),
    MIO_PACKAGE_MARKER_MAX_BYTES
  )
  return isMioCompiledOutputMarker(content)
}

export function hasAppImagePathEnvironment(environment: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(environment.APPIMAGE)
}

export function openAppImageRuntimeIdentity(
  input: AppImageRuntimeIdentityInput = {}
): OpenAppImageRuntimeIdentity | null {
  const paths = resolveAppImageRuntimePaths(input)
  if (!paths) {
    return null
  }

  const { appImagePath, runtimeRoot, execPath, resourcesPath } = paths
  const descriptor = openAppImageDescriptor(appImagePath, { requireAppImageHeader: true })
  if (!descriptor) {
    return null
  }

  try {
    const realRuntimeRoot = realpathSync(runtimeRoot)
    if (
      realpathSync(resourcesPath) !== join(realRuntimeRoot, 'resources') ||
      !isExecutablePayloadFile(realRuntimeRoot, execPath) ||
      !isExecutablePayloadFile(realRuntimeRoot, join(runtimeRoot, 'AppRun')) ||
      !hasAppImagePackageEvidence(realRuntimeRoot, resourcesPath) ||
      !descriptor.matchesCurrentStats()
    ) {
      descriptor.close()
      return null
    }
  } catch {
    descriptor.close()
    return null
  }

  return { appImagePath, descriptor }
}

export function resolveAppImageRuntimeIdentity(
  input: AppImageRuntimeIdentityInput = {}
): AppImageRuntimeIdentity | null {
  const opened = openAppImageRuntimeIdentity(input)
  if (!opened) {
    return null
  }
  opened.descriptor.close()
  return { appImagePath: opened.appImagePath }
}

export { resolveAppImageRuntimeIdentityAsync } from './appimage-runtime-probe'

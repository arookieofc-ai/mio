import { mkdir, mkdtemp, readlink, rm, rmdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { resolveCachedAppImagePayloadRoot } from './appimage-cache-layout'
import { removeExtractedAppImagePayload } from './appimage-payload-removal'
import { LINUX_CLI_COMMAND_NAME } from '../packaged-assets/bundled-cli-launcher-path'
import {
  appImageCacheDigest,
  appImageNamespaceKey,
  resolveAppImageCacheKeyAsync
} from '../../../shared/desktop-distribution/appimage/appimage-cache-identity'
import {
  APPIMAGE_EXTRACTION_TIMEOUT_MS,
  getAppImageActiveExtractionPath,
  pruneAppImageExtractedRoots,
  trackAppImageExtraction
} from './appimage-extraction-pruning'
import type { AppImageDescriptor } from '../../updater/linux-package/appimage-descriptor'
import {
  isAppImageStableLauncherReady,
  publishAppImageLauncherEndpoint,
  resolveAppImageLauncherEndpointPath,
  resolveAppImageStableLauncherPath
} from './appimage-stable-launcher'
import {
  acquireAppImageExtractionDescriptor,
  hasPayloadLauncherAsync,
  publishExtractedRoot,
  recordAppImageSource,
  remainingAppImageExtractionMs,
  runAppImageExtract,
  runAppImageExtractFromDescriptor,
  type AppImageExtractedRoot,
  type AppImageExtractionOptions,
  type AppImageExtractRunner
} from './appimage-extract-runner'

export {
  runAppImageExtract,
  type AppImageExtractedRoot,
  type AppImageExtractionOptions,
  type AppImageExtractRunner
}

const CACHE_DIR_SEGMENTS = ['mio', 'appimage'] as const
const EXTRACT_OUTPUT_DIR = 'squashfs-root'
const MAX_GENERATION_ATTEMPTS = 2
const EXTRACTION_STAGING_PREFIX = '.extract-'

export function getAppImageCacheRootPath(homePath = homedir()): string {
  const xdgCacheHome = process.env.XDG_CACHE_HOME
  const cacheHome =
    xdgCacheHome && isAbsolute(xdgCacheHome) ? xdgCacheHome : join(homePath, '.cache')
  return join(cacheHome, ...CACHE_DIR_SEGMENTS)
}

export async function resolveAppImageExtractedRoot(
  options: AppImageExtractionOptions
): Promise<AppImageExtractedRoot | null> {
  const descriptor = options.appImageDescriptor
  const cacheKey = descriptor
    ? descriptor.matchesCurrentStats()
      ? descriptor.cacheKey
      : null
    : await resolveAppImageCacheKeyAsync(options.appImagePath)
  if (!cacheKey) {
    return null
  }
  const cacheRootPath = resolveAppImageCacheRootPath(options)
  const rootPath = join(resolveAppImageNamespacePath(options), cacheKey)
  return extractedRootAt(rootPath, cacheRootPath)
}

export function isAppImageExtractedLauncherPath(
  options: AppImageExtractionOptions,
  candidatePath: string,
  launcherName = LINUX_CLI_COMMAND_NAME
): boolean {
  if (!isAbsolute(candidatePath)) {
    return false
  }
  const cacheRootPath = resolveAppImageCacheRootPath(options)
  if (
    launcherName === LINUX_CLI_COMMAND_NAME &&
    resolve(candidatePath) === resolveAppImageStableLauncherPath(cacheRootPath)
  ) {
    return true
  }

  return resolveCachedAppImagePayloadRoot(cacheRootPath, candidatePath, launcherName) !== null
}

export async function isAppImageExtractionComplete(root: AppImageExtractedRoot): Promise<boolean> {
  return hasPayloadLauncherAsync(root.rootPath)
}

export async function isAppImageInstalledLauncherCurrent(
  options: AppImageExtractionOptions
): Promise<boolean> {
  const root = await resolveAppImageExtractedRoot(options)
  const cacheRootPath = resolveAppImageCacheRootPath(options)
  if (
    !root ||
    !(await isAppImageStableLauncherReady(cacheRootPath)) ||
    !(await hasPayloadLauncherAsync(root.rootPath))
  ) {
    return false
  }
  const endpointPath = resolveAppImageLauncherEndpointPath(cacheRootPath, 'installed')
  try {
    return resolve(dirname(endpointPath), await readlink(endpointPath)) === root.payloadLauncherPath
  } catch {
    return false
  }
}

export async function isAppImageInstalledLauncherOwnedBySibling(
  options: AppImageExtractionOptions
): Promise<boolean> {
  const cacheRootPath = resolveAppImageCacheRootPath(options)
  const endpointPath = resolveAppImageLauncherEndpointPath(cacheRootPath, 'installed')
  try {
    const targetPath = resolve(dirname(endpointPath), await readlink(endpointPath))
    const targetRoot = resolveCachedAppImagePayloadRoot(cacheRootPath, targetPath)
    return (
      targetRoot !== null &&
      (await hasPayloadLauncherAsync(targetRoot)) &&
      dirname(targetRoot) !== resolveAppImageNamespacePath(options) &&
      dirname(targetRoot) !== resolveLegacyAppImageNamespacePath(options)
    )
  } catch {
    return false
  }
}

export async function ensureAppImageExtractedRoot(
  options: AppImageExtractionOptions
): Promise<AppImageExtractedRoot | null> {
  const maxAttempts = options.appImageDescriptor ? 1 : MAX_GENERATION_ATTEMPTS
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (
      options.signal?.aborted ||
      remainingAppImageExtractionMs(options.deadlineAt, APPIMAGE_EXTRACTION_TIMEOUT_MS) <= 0
    ) {
      return null
    }
    const acquired = acquireAppImageExtractionDescriptor(options)
    if (!acquired) {
      return null
    }
    const { descriptor, owned } = acquired
    try {
      const root = resolveExtractedRootFromDescriptor(options, descriptor)
      if (!root) {
        return null
      }
      const complete = (await hasPayloadLauncherAsync(root.rootPath))
        ? descriptor.matchesCurrentStats()
        : await extractAppImageGeneration(options, root, descriptor)
      if (
        !complete ||
        options.signal?.aborted ||
        !descriptor.matchesCurrentStats() ||
        !(await hasPayloadLauncherAsync(root.rootPath))
      ) {
        await cleanFailedEndpointPublication(root)
        continue
      }
      const launcherPath = await publishAppImageLauncherEndpoint(
        resolveAppImageCacheRootPath(options),
        'installed',
        root.payloadLauncherPath
      )
      if (launcherPath === root.stableLauncherPath) {
        await rm(getAppImageActiveExtractionPath(root.rootPath), { force: true }).catch(() => {})
        await recordAppImageSource(dirname(root.rootPath), installedPathOf(options))
        return root
      }
      await cleanFailedEndpointPublication(root)
    } finally {
      if (owned) {
        descriptor.close()
      }
    }
  }
  return null
}

async function cleanFailedEndpointPublication(root: AppImageExtractedRoot): Promise<void> {
  await rm(getAppImageActiveExtractionPath(root.rootPath), { force: true }).catch(() => {})
  await pruneAppImageExtractedRoots(root.rootPath)
}

async function extractAppImageGeneration(
  options: AppImageExtractionOptions,
  root: AppImageExtractedRoot,
  descriptor: AppImageDescriptor
): Promise<boolean> {
  const namespacePath = dirname(root.rootPath)
  await mkdir(namespacePath, { recursive: true })
  const stagingPath = await mkdtemp(join(namespacePath, EXTRACTION_STAGING_PREFIX))
  const stopTracking = trackAppImageExtraction(stagingPath)
  try {
    const timeoutMs = remainingAppImageExtractionMs(
      options.deadlineAt,
      APPIMAGE_EXTRACTION_TIMEOUT_MS
    )
    if (options.signal?.aborted || timeoutMs <= 0 || !descriptor.matchesCurrentStats()) {
      return false
    }
    const runner = options.runExtract ?? runAppImageExtractFromDescriptor
    await runner(options.appImagePath, stagingPath, timeoutMs, descriptor.fd, options.signal)
    const extractedPath = join(stagingPath, EXTRACT_OUTPUT_DIR)
    if (
      options.signal?.aborted ||
      !(await hasPayloadLauncherAsync(extractedPath)) ||
      !descriptor.matchesCurrentStats()
    ) {
      return false
    }
    await writeFile(getAppImageActiveExtractionPath(root.rootPath), '')
    return await publishExtractedRoot(extractedPath, root.rootPath)
  } catch {
    // A concurrent extractor may have published the same payload first; still require descriptor proof.
    return (
      !options.signal?.aborted &&
      descriptor.matchesCurrentStats() &&
      (await hasPayloadLauncherAsync(root.rootPath))
    )
  } finally {
    stopTracking()
    await removeExtractedAppImagePayload(stagingPath).catch(() => {})
    await rmdir(namespacePath).catch(() => {})
  }
}

export function resolveAppImageNamespacePath(options: AppImageExtractionOptions): string {
  return join(resolveAppImageCacheRootPath(options), appImageNamespaceKey(installedPathOf(options)))
}

function installedPathOf(options: AppImageExtractionOptions): string {
  return options.installedAppImagePath ?? options.appImagePath
}

/** The namespace pre-lease builds used for this AppImage path. */
export function resolveLegacyAppImageNamespacePath(options: AppImageExtractionOptions): string {
  return join(resolveAppImageCacheRootPath(options), appImageCacheDigest(options.appImagePath))
}

export function resolveAppImageCacheRootPath(options: AppImageExtractionOptions): string {
  return resolve(options.cacheRootPath ?? getAppImageCacheRootPath())
}

function extractedRootAt(rootPath: string, cacheRootPath: string): AppImageExtractedRoot {
  return {
    rootPath,
    payloadLauncherPath: join(rootPath, 'resources', 'bin', LINUX_CLI_COMMAND_NAME),
    stableLauncherPath: resolveAppImageStableLauncherPath(cacheRootPath)
  }
}

function resolveExtractedRootFromDescriptor(
  options: AppImageExtractionOptions,
  descriptor: AppImageDescriptor
): AppImageExtractedRoot | null {
  if (!descriptor.matchesCurrentStats()) {
    return null
  }
  const cacheRootPath = resolveAppImageCacheRootPath(options)
  const rootPath = join(resolveAppImageNamespacePath(options), descriptor.cacheKey)
  return extractedRootAt(rootPath, cacheRootPath)
}

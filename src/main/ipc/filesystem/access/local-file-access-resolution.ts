import { dirname, isAbsolute, resolve } from 'node:path'

import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import {
  formatUncHostNotAllowedMessage,
  type LocalFileAccess
} from '../../../../shared/file-access/local-file-access'
import {
  extractUncShareHost,
  isSameUncHost,
  normalizeAllowedUncHosts
} from '../../../../shared/file-access/unc-host'
import {
  PATH_ACCESS_DENIED_MESSAGE,
  resolveAuthorizedPath,
  type ResolveAuthorizedPathOptions
} from './filesystem-auth'
import { isDescendantOrEqual } from '../../../filesystem/local-file-io/filesystem-path-containment'
import { getFloatingWorkspaceFileRoots } from '../../worktrees/floating-workspace-directory'
import { isDeviceNamespacePath, isNetworkSharePath } from './automatic-load-path-text'
import { isWindowsReservedDeviceName } from '../../../filesystem/windows-entry-name'

import { isChatImageTarget } from './chat-image-target'
import { realpathAcrossWslDriveMount } from '../../../wsl/filesystem/wsl-unc-drive-fs-path'
import { resolveProjectFolderLinkPath } from '../../shell/project-folder-link-path'
import { assertWslBridgePathOnline } from '../../../wsl/host-lifecycle/wsl-bridge-offline'

const USER_FILE_NEEDS_ABSOLUTE_PATH_MESSAGE =
  'Access denied: a file opened by name needs an absolute path.'

const CHAT_IMAGE_TYPE_MESSAGE = 'Access denied: a chat can only show local image files.'

export async function resolveDesktopAuthorizedPath(
  targetPath: string,
  store: RuntimeStore,
  options: ResolveAuthorizedPathOptions = {}
): Promise<string> {
  assertWslBridgePathOnline(targetPath)
  return resolveAuthorizedPath(targetPath, store, {
    ...options,
    ...(await getFloatingWorkspaceFileRoots(store))
  })
}

/** User-named absolute paths require no root and grant no persistent access. */
function resolveUserNamedLocalPath(
  targetPath: string,
  store: RuntimeStore,
  requestHosts?: readonly string[]
): string {
  // Reject raw relative and drive-relative paths before resolve can anchor them to main's cwd.
  if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
    throw new Error(USER_FILE_NEEDS_ABSOLUTE_PATH_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  // Device namespace and Windows reserved device names never allow unprompted or user-named I/O.
  if (isRefusedAutomaticLoadPath(targetPath) || isRefusedAutomaticLoadPath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  // External SMB shares require an explicit approved host (registered SMB roots already passed above).
  if (isNetworkSharePath(resolvedTarget)) {
    const host = extractUncShareHost(resolvedTarget)
    if (!host) {
      throw new Error(PATH_ACCESS_DENIED_MESSAGE)
    }
    const approved = [store.getSettings().allowedUncHosts, requestHosts].some((hosts) =>
      hosts?.some((entry) => isSameUncHost(host, entry))
    )
    if (!approved) {
      throw new Error(formatUncHostNotAllowedMessage(host))
    }
  }
  return resolvedTarget
}

// Resolve path text first because devices can hide behind dot and parent segments.
function isRefusedAutomaticLoadPath(filePath: string): boolean {
  return isDeviceNamespacePath(filePath) || isWindowsReservedDeviceName(filePath)
}

/** Allow document-local resources; reject outside-folder or network paths before filesystem access and contain symlink targets. */
async function resolveDocumentResourcePath(
  targetPath: string,
  documentPath: string
): Promise<string> {
  if (
    typeof targetPath !== 'string' ||
    !isAbsolute(targetPath) ||
    typeof documentPath !== 'string' ||
    !isAbsolute(documentPath)
  ) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  if (isRefusedAutomaticLoadPath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const documentFolder = dirname(resolve(documentPath))
  if (isNetworkSharePath(resolvedTarget) || !isDescendantOrEqual(resolvedTarget, documentFolder)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const realTarget = resolve(await realpathAcrossWslDriveMount(resolvedTarget))
  if (
    !isDescendantOrEqual(realTarget, resolve(await realpathAcrossWslDriveMount(documentFolder)))
  ) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  if (isRefusedAutomaticLoadPath(realTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  return realTarget
}

/** Chat accepts absolute images by real target type; network shares are readable only inside registered project roots. */
async function resolveChatImagePath(targetPath: string, store: RuntimeStore): Promise<string> {
  if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  if (isRefusedAutomaticLoadPath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  if (isNetworkSharePath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const realTarget = resolve(await realpathAcrossWslDriveMount(resolvedTarget))
  if (isRefusedAutomaticLoadPath(realTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  if (isNetworkSharePath(realTarget) && !isNetworkSharePath(resolvedTarget)) {
    // A local link can resolve onto a share; only registered project roots authorize that target.
    await resolveDesktopAuthorizedPath(realTarget, store)
  }
  // A .png symlink to a secret is not an image.
  if (!(await isChatImageTarget(realTarget))) {
    throw new Error(CHAT_IMAGE_TYPE_MESSAGE)
  }
  return realTarget
}

/** Writes beside an opened document must remain within its real folder. */
async function resolveDocumentFolderPath(
  targetPath: string,
  documentPath: string
): Promise<string> {
  if (
    typeof targetPath !== 'string' ||
    !isAbsolute(targetPath) ||
    typeof documentPath !== 'string' ||
    !isAbsolute(documentPath)
  ) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  const documentFolder = dirname(resolve(documentPath))
  if (
    isRefusedAutomaticLoadPath(resolvedTarget) ||
    !isDescendantOrEqual(resolvedTarget, documentFolder)
  ) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const realTarget = resolve(await realpathAcrossWslDriveMount(resolvedTarget))
  const realFolder = resolve(await realpathAcrossWslDriveMount(documentFolder))
  if (isRefusedAutomaticLoadPath(realTarget) || !isDescendantOrEqual(realTarget, realFolder)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  return realTarget
}

// Unknown IPC access kinds fall back to ordinary project-root authorization.
function parseLocalFileAccess(access: unknown): LocalFileAccess | undefined {
  if (typeof access !== 'object' || access === null || !('kind' in access)) {
    return undefined
  }
  if (access.kind === 'user-file') {
    return {
      kind: 'user-file',
      ...('approvedUncHosts' in access
        ? { approvedUncHosts: normalizeAllowedUncHosts(access.approvedUncHosts) }
        : {})
    }
  }
  if (access.kind === 'chat-image') {
    return { kind: 'chat-image' }
  }
  if (
    access.kind === 'document-folder' &&
    'documentPath' in access &&
    typeof access.documentPath === 'string'
  ) {
    return { kind: 'document-folder', documentPath: access.documentPath }
  }
  if (access.kind === 'project-folder-link') {
    return { kind: 'project-folder-link' }
  }
  if (
    access.kind === 'document-resource' &&
    'documentPath' in access &&
    typeof access.documentPath === 'string'
  ) {
    return { kind: 'document-resource', documentPath: access.documentPath }
  }
  return undefined
}

export type LocalRequestOperation =
  | 'read'
  | 'list'
  | 'write'
  | 'rename-from'
  | 'rename-to'
  | 'import-into'

type KindRule = (targetPath: string) => Promise<string>

function declaredKindRule(
  fileAccess: LocalFileAccess,
  operation: LocalRequestOperation,
  store: RuntimeStore
): KindRule | undefined {
  switch (fileAccess.kind) {
    case 'user-file':
      // Only the opened document itself receives rename access; listings need a project folder link.
      return operation !== 'import-into' && operation !== 'list'
        ? async (targetPath) =>
            resolveUserNamedLocalPath(targetPath, store, fileAccess.approvedUncHosts)
        : undefined
    case 'document-resource':
      return operation === 'read'
        ? (targetPath) => resolveDocumentResourcePath(targetPath, fileAccess.documentPath)
        : undefined
    case 'chat-image':
      return operation === 'read'
        ? (targetPath) => resolveChatImagePath(targetPath, store)
        : undefined
    case 'document-folder':
      return operation === 'import-into'
        ? (targetPath) => resolveDocumentFolderPath(targetPath, fileAccess.documentPath)
        : undefined
    case 'project-folder-link':
      return operation === 'list'
        ? (targetPath) =>
            // Why project roots only: Mio's floating folder is not a project a link can lead out of.
            resolveProjectFolderLinkPath(targetPath, (path) => resolveAuthorizedPath(path, store))
        : undefined
  }
}

/** Declared access adds paths beyond project roots without refusing paths the default check allows. */
export async function resolveLocalRequestPath(
  targetPath: string,
  access: unknown,
  store: RuntimeStore,
  operation: LocalRequestOperation
): Promise<string> {
  // Rename operates on link entries, not their resolved targets.
  const options = { preserveSymlink: operation === 'rename-from' || operation === 'rename-to' }
  const fileAccess = parseLocalFileAccess(access)
  if (typeof targetPath === 'string') {
    assertWslBridgePathOnline(targetPath)
  }
  const kindRule = fileAccess && declaredKindRule(fileAccess, operation, store)
  if (!fileAccess || !kindRule) {
    return resolveDesktopAuthorizedPath(targetPath, store, options)
  }
  if (typeof targetPath !== 'string') {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  // Device names must be refused before any automatic load, even inside projects.
  const automaticLoad = fileAccess.kind === 'document-resource' || fileAccess.kind === 'chat-image'
  if (automaticLoad && isRefusedAutomaticLoadPath(resolve(targetPath))) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  // The default textual root check refuses outside paths without contacting shares.
  const insideRoots = await resolveDesktopAuthorizedPath(targetPath, store, options).catch(
    () => undefined
  )
  if (insideRoots === undefined) {
    return kindRule(targetPath)
  }
  if (automaticLoad && isRefusedAutomaticLoadPath(insideRoots)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  return insideRoots
}

export function resolveLocalFileRequestPath(
  targetPath: string,
  access: unknown,
  store: RuntimeStore
): Promise<string> {
  return resolveLocalRequestPath(targetPath, access, store, 'read')
}

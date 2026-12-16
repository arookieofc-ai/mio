import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type {
  ShellOpenExternalEditorRequest,
  ShellOpenExternalEditorResult,
  ShellOpenLocalPathFailureReason,
  ShellOpenLocalPathResult
} from '../../../shared/shell/opening/shell-open-types'
import {
  parseRoutableExecutionHostId,
  toSshExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { getWindowsPathAccess } from '@/lib/files/os-open/windows-path-access'
import { validatePathExistenceBatch } from '../../../shared/file-access/path-existence-batch'
import { mayAccessLocalPathWithoutUncPrompt } from '@/lib/files/access/unc-host-local-path-gate'
import { approveUncPathForAccess } from '@/lib/files/access/unc-host-approval'
import type { SshExternalEditorAuthorityResult } from '../../../shared/remote-runtime/ssh/ssh-types'
import { createShellApi } from './preload-api/browser/web-shell-api'
import { callRuntimeResult } from './runtime/client/web-runtime-calls'
import { getBrowserPlatform } from './preload-api/web-storage'
import { invokeNative, invokePlugin, isTauriNativeHost } from './tauri-native-host'
import { openLinkedFileWithSystemDefault } from './tauri-native-linked-file-open'
import { translate } from '@/i18n/i18n'
import {
  isWindowsAbsoluteShellPath,
  normalizePosixShellPath,
  normalizeWindowsShellPath
} from './shell-path-normalization'

// Why silent: Electron drops malformed or disallowed URLs without throwing and
// callers fire-and-forget, so a throw would surface as an unhandled rejection.
function isAllowedExternalUrl(url: string): boolean {
  let protocol: string
  try {
    protocol = new URL(url).protocol
  } catch {
    return false
  }
  return ['http:', 'https:', 'mailto:', 'tel:'].includes(protocol)
}

function toPickedPaths(value: string | string[] | null): string[] {
  if (Array.isArray(value)) {
    return value
  }
  return value ? [value] : []
}

async function pickPaths(options: Record<string, unknown>): Promise<string[]> {
  const result = await invokePlugin<string | string[] | null>('dialog', 'open', { options })
  const paths = toPickedPaths(result)
  for (const path of paths) {
    approveUncPathForAccess(path)
  }
  return paths
}

type ResolvedOwnedShellPath =
  | { ok: true; path: string }
  | { ok: false; reason: ShellOpenLocalPathFailureReason }

/**
 * The desktop side of resolveOwnedPathTarget: this computer's paths resolve
 * as themselves, a WSL host's through its \\wsl.localhost spelling, and
 * every other owner is refused with the same reason main returns.
 */
async function resolveOwnedShellTarget(
  path: string,
  ownerHostId: unknown,
  pathExists: (path: string) => Promise<boolean>
): Promise<ResolvedOwnedShellPath> {
  const host = typeof ownerHostId === 'string' ? parseRoutableExecutionHostId(ownerHostId) : null
  if (host?.kind === 'local') {
    if (getBrowserPlatform() !== 'win32') {
      const normalized = normalizePosixShellPath(path)
      if (!normalized.startsWith('/')) {
        return { ok: false, reason: 'not-absolute' }
      }
      return (await pathExists(normalized))
        ? { ok: true, path: normalized }
        : { ok: false, reason: 'not-found' }
    }
    const normalized = normalizeWindowsShellPath(path)
    if (!isWindowsAbsoluteShellPath(normalized)) {
      return { ok: false, reason: 'not-absolute' }
    }
    return (await pathExists(normalized))
      ? { ok: true, path: normalized }
      : { ok: false, reason: 'not-found' }
  }
  const access = typeof ownerHostId === 'string' ? getWindowsPathAccess(ownerHostId) : null
  if (!access) {
    return { ok: false, reason: 'remote-runtime-unsupported' }
  }
  const windowsPath = access.toWindows(path)
  if (!windowsPath) {
    return { ok: false, reason: 'not-absolute' }
  }
  const normalized = normalizeWindowsShellPath(windowsPath)
  if (!isWindowsAbsoluteShellPath(normalized)) {
    return { ok: false, reason: 'not-absolute' }
  }
  return (await pathExists(normalized))
    ? { ok: true, path: normalized }
    : { ok: false, reason: 'not-found' }
}

export function createTauriNativeShellApi(): NonNullable<Partial<PreloadApi>['shell']> | undefined {
  if (!isTauriNativeHost()) {
    return undefined
  }
  const fallback = createShellApi()
  const existsNative = (path: string): Promise<boolean> =>
    mayAccessLocalPathWithoutUncPrompt(path)
      ? invokeNative<boolean>('mio_path_exists', { path })
      : Promise.resolve(false)
  const revealNativePath = async (path: string): Promise<ShellOpenLocalPathResult> => {
    try {
      // tauri-plugin-opener 2.x expects `paths: Vec<PathBuf>` on `reveal_item_in_dir`.
      await invokePlugin('opener', 'reveal_item_in_dir', { paths: [path] })
      return { ok: true }
    } catch {
      return { ok: false, reason: 'launch-failed' }
    }
  }
  const openNativePath = async (path: string): Promise<boolean> => {
    try {
      await invokeNative<void>('mio_open_path', { path })
      return true
    } catch {
      return false
    }
  }
  const resolveShellTarget = (
    path: string,
    ownerHostId: unknown
  ): Promise<ResolvedOwnedShellPath> => resolveOwnedShellTarget(path, ownerHostId, existsNative)
  return {
    ...fallback,
    // Why reveal, not open: Electron's shell:openPath handler reuses the
    // file-manager reveal path for this legacy fire-and-forget call.
    openPath: async (path, ownerHostId) => {
      const target = await resolveShellTarget(path, ownerHostId)
      if (target.ok) {
        await revealNativePath(target.path)
      }
    },
    openInFileManager: async (path, ownerHostId) => {
      const target = await resolveShellTarget(path, ownerHostId)
      if (!target.ok) {
        return target
      }
      return revealNativePath(target.path)
    },
    openInExternalEditor: async (
      request: ShellOpenExternalEditorRequest
    ): Promise<ShellOpenExternalEditorResult> => {
      if (!request.connectionId && !mayAccessLocalPathWithoutUncPrompt(request.path)) {
        return { ok: false, reason: 'not-found' }
      }
      try {
        const connectionId = request.connectionId?.trim()
        if (connectionId) {
          if (request.ownerHostId !== toSshExecutionHostId(connectionId)) {
            return { ok: false, reason: 'remote-runtime-unsupported' }
          }
          const authority = await callRuntimeResult<SshExternalEditorAuthorityResult>(
            'ssh.resolveExternalEditorAuthority',
            { targetId: connectionId }
          )
          if (!authority.ok) {
            return authority
          }
          return await invokeNative<ShellOpenExternalEditorResult>('mio_open_external_editor', {
            args: { ...request, sshAuthority: authority.authority }
          })
        }
        return await invokeNative<ShellOpenExternalEditorResult>('mio_open_external_editor', {
          args: request
        })
      } catch {
        return { ok: false, reason: 'launch-failed' }
      }
    },
    openUrl: async (url) => {
      if (!isAllowedExternalUrl(url)) {
        return
      }
      await invokePlugin('opener', 'open_url', { url, with: null })
    },
    openFilePath: async (path, ownerHostId) => {
      const target = await resolveShellTarget(path, ownerHostId)
      if (!target.ok) {
        return false
      }
      return (
        (await openLinkedFileWithSystemDefault(
          target.path,
          false,
          openNativePath,
          revealNativePath
        )) !== 'failed'
      )
    },
    openFileUri: async (uri, ownerHostId) => {
      if (parseRoutableExecutionHostId(ownerHostId)?.kind !== 'local') {
        return 'failed'
      }
      let parsed: URL
      let path: string
      try {
        parsed = new URL(uri)
        path = decodeURIComponent(parsed.pathname)
      } catch {
        return 'failed'
      }
      if (parsed.protocol !== 'file:') {
        return 'failed'
      }
      // Why: only this computer's files open here; a remote host's URI never resolves locally.
      if (parsed.hostname && parsed.hostname !== 'localhost') {
        return 'failed'
      }
      if (getBrowserPlatform() === 'win32' && /^\/[A-Za-z]:/.test(path)) {
        path = path.slice(1)
      }
      const target = await resolveShellTarget(path, ownerHostId)
      if (!target.ok) {
        return 'failed'
      }
      return openLinkedFileWithSystemDefault(target.path, true, openNativePath, revealNativePath)
    },
    pathsExist: async (paths) => {
      validatePathExistenceBatch(paths)
      const permitted = paths.map((path) => mayAccessLocalPathWithoutUncPrompt(path))
      if (permitted.every(Boolean)) {
        return invokeNative<boolean[]>('mio_paths_exist', { paths })
      }
      const results = await invokeNative<boolean[]>('mio_paths_exist', {
        paths: paths.filter((_path, index) => permitted[index])
      })
      let cursor = 0
      return permitted.map((allowed) => (allowed ? (results[cursor++] ?? false) : false))
    },
    pathExists: (path) =>
      mayAccessLocalPathWithoutUncPrompt(path)
        ? invokeNative<boolean>('mio_path_exists', { path })
        : Promise.resolve(false),
    pickAttachment: async () =>
      (
        await pickPaths({
          title: translate('auto.web.tauriNative.dialog.selectAttachment', 'Select attachment'),
          multiple: false,
          directory: false
        })
      )[0] ?? null,
    pickAttachments: () =>
      pickPaths({
        title: translate('auto.web.tauriNative.dialog.selectAttachments', 'Select attachments'),
        multiple: true,
        directory: false
      }),
    pickImage: async () =>
      (
        await pickPaths({
          title: translate('auto.web.tauriNative.dialog.selectImage', 'Select image'),
          multiple: false,
          directory: false,
          filters: [
            {
              name: 'Images',
              extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico']
            }
          ]
        })
      )[0] ?? null,
    pickRepoIconImage: async () => {
      const filePath = (
        await pickPaths({
          title: translate(
            'auto.web.tauriNative.dialog.selectRepositoryIcon',
            'Select repository icon'
          ),
          multiple: false,
          directory: false,
          filters: [{ name: 'PNG images', extensions: ['png'] }]
        })
      )[0]
      return filePath
        ? invokeNative<{ dataUrl: string; fileName: string }>('mio_read_file_data_url', {
            path: filePath
          })
        : null
    },
    pickAudio: async () =>
      (
        await pickPaths({
          title: translate('auto.web.tauriNative.dialog.selectAudio', 'Select audio'),
          multiple: false,
          directory: false,
          filters: [{ name: 'Audio', extensions: ['ogg', 'mp3', 'wav', 'm4a', 'aac', 'flac'] }]
        })
      )[0] ?? null,
    pickDirectory: async ({ defaultPath }) =>
      (
        await pickPaths({
          title: translate('auto.web.tauriNative.dialog.selectDirectory', 'Select directory'),
          multiple: false,
          directory: true,
          ...(defaultPath ? { defaultPath } : {})
        })
      )[0] ?? null
  }
}

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  rename,
  symlink,
  unlink,
  writeFile,
  type FileHandle
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { LINUX_CLI_COMMAND_NAME } from '../packaged-assets/bundled-cli-launcher-path'
import { quotePosixShellDoubleQuotedApostrophe } from '../../../shared/shell/launch/shell-argument-quoting'

const LAUNCHER_DIRECTORY_NAME = 'launcher'
const LIVE_ENDPOINT_NAME = 'live'
const INSTALLED_ENDPOINT_NAME = 'installed'
const LAUNCHER_MARKER = '# mio-appimage-stable-launcher'
const LAUNCHER_WAIT_SECONDS = 5
const LAUNCHER_MAX_BYTES = 16 * 1024

export type AppImageLauncherEndpoint = 'live' | 'installed'

export function resolveAppImageStableLauncherPath(cacheRootPath: string): string {
  return join(resolve(cacheRootPath), LAUNCHER_DIRECTORY_NAME, LINUX_CLI_COMMAND_NAME)
}

export function resolveAppImageLauncherEndpointPath(
  cacheRootPath: string,
  endpoint: AppImageLauncherEndpoint
): string {
  return join(
    dirname(resolveAppImageStableLauncherPath(cacheRootPath)),
    endpoint === 'live' ? LIVE_ENDPOINT_NAME : INSTALLED_ENDPOINT_NAME
  )
}

export async function isAppImageStableLauncherReady(cacheRootPath: string): Promise<boolean> {
  const launcherPath = resolveAppImageStableLauncherPath(cacheRootPath)
  return isExactExecutableLauncher(launcherPath, buildStableLauncherScript(cacheRootPath))
}

/** Ensures the persistent wrapper exists without publishing an endpoint. */
export async function ensureAppImageStableLauncher(cacheRootPath: string): Promise<string | null> {
  return ensureAppImageStableLauncherFile(cacheRootPath)
}

/** Removes the legacy live endpoint only when it is a symlink. */
export async function removeAppImageLegacyLiveEndpoint(cacheRootPath: string): Promise<void> {
  const endpointPath = resolveAppImageLauncherEndpointPath(cacheRootPath, 'live')
  try {
    if ((await lstat(endpointPath)).isSymbolicLink()) {
      await unlink(endpointPath)
    }
  } catch {}
}

export async function publishAppImageLauncherEndpoint(
  cacheRootPath: string,
  endpoint: 'installed',
  targetPath: string
): Promise<string | null> {
  const launcherPath = await ensureAppImageStableLauncherFile(cacheRootPath)
  if (!launcherPath) {
    return null
  }

  const endpointPath = resolveAppImageLauncherEndpointPath(cacheRootPath, endpoint)
  const temporaryPath = join(dirname(endpointPath), `.${endpoint}-${process.pid}-${randomUUID()}`)
  try {
    await symlink(targetPath, temporaryPath)
    await rename(temporaryPath, endpointPath)
    return launcherPath
  } catch {
    return null
  } finally {
    try {
      await unlink(temporaryPath)
    } catch {}
  }
}

async function ensureAppImageStableLauncherFile(cacheRootPath: string): Promise<string | null> {
  const launcherPath = resolveAppImageStableLauncherPath(cacheRootPath)
  const content = buildStableLauncherScript(cacheRootPath)
  try {
    await mkdir(dirname(launcherPath), { recursive: true })
    if (!(await installLauncher(launcherPath, content))) {
      return null
    }
    return launcherPath
  } catch {
    return null
  }
}

async function installLauncher(launcherPath: string, content: string): Promise<boolean> {
  if (await isExactExecutableLauncher(launcherPath, content)) {
    return true
  }
  const temporaryPath = join(
    dirname(launcherPath),
    `.${LINUX_CLI_COMMAND_NAME}-${process.pid}-${randomUUID()}`
  )
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o755 })
    if (await publishLauncherIfVacant(temporaryPath, launcherPath)) {
      return true
    }
    if (!(await isOwnedLauncher(launcherPath))) {
      return false
    }
    return await replaceOwnedLauncher(launcherPath, temporaryPath, content)
  } finally {
    await unlinkIfPresent(temporaryPath)
  }
}

async function replaceOwnedLauncher(
  launcherPath: string,
  replacementPath: string,
  replacementContent: string
): Promise<boolean> {
  const displacedPath = join(
    dirname(launcherPath),
    `.mio-preserved-launcher-${process.pid}-${randomUUID()}`
  )
  try {
    await rename(launcherPath, displacedPath)
  } catch {
    return await isExactExecutableLauncher(launcherPath, replacementContent)
  }

  if (!(await isOwnedLauncher(displacedPath))) {
    await restoreForeignLauncher(displacedPath, launcherPath)
    return false
  }

  if (
    (await publishLauncherIfVacant(replacementPath, launcherPath)) ||
    (await isExactExecutableLauncher(launcherPath, replacementContent))
  ) {
    await unlinkIfPresent(displacedPath)
    return true
  }

  if (await publishLauncherIfVacant(displacedPath, launcherPath)) {
    await unlinkIfPresent(displacedPath)
  }
  return await isExactExecutableLauncher(launcherPath, replacementContent)
}

async function restoreForeignLauncher(displacedPath: string, launcherPath: string): Promise<void> {
  if (await publishLauncherIfVacant(displacedPath, launcherPath)) {
    await unlinkIfPresent(displacedPath)
  }
}

async function publishLauncherIfVacant(
  sourcePath: string,
  destinationPath: string
): Promise<boolean> {
  try {
    await link(sourcePath, destinationPath)
    return true
  } catch {}
  try {
    await copyFile(sourcePath, destinationPath, constants.COPYFILE_EXCL)
    return true
  } catch {
    return false
  }
}

async function isExactExecutableLauncher(launcherPath: string, content: string): Promise<boolean> {
  const launcher = await readLauncherFile(launcherPath)
  return launcher?.executable === true && launcher.content === content
}

async function isOwnedLauncher(launcherPath: string): Promise<boolean> {
  return (await readLauncherFile(launcherPath))?.content.split('\n')[1] === LAUNCHER_MARKER
}

async function readLauncherFile(
  launcherPath: string
): Promise<{ content: string; executable: boolean } | null> {
  let handle: FileHandle | undefined
  try {
    handle = await open(
      launcherPath,
      constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW
    )
    const before = await handle.stat()
    if (!before.isFile() || before.size > LAUNCHER_MAX_BYTES) {
      return null
    }
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (bytesRead === 0) {
        return null
      }
      offset += bytesRead
    }
    const after = await handle.stat()
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      return null
    }
    return { content: bytes.toString('utf8'), executable: (before.mode & 0o111) !== 0 }
  } catch {
    return null
  } finally {
    if (handle !== undefined) {
      try {
        await handle.close()
      } catch {
        // Advisory cleanup must not override the verified launcher read.
      }
    }
  }
}

async function unlinkIfPresent(candidatePath: string): Promise<void> {
  try {
    await unlink(candidatePath)
  } catch {}
}

function buildStableLauncherScript(cacheRootPath: string): string {
  const launcherDirectory = dirname(resolveAppImageStableLauncherPath(cacheRootPath))
  return `#!/usr/bin/env bash
${LAUNCHER_MARKER}
shopt -s execfail
launcher_dir=${quotePosixShellDoubleQuotedApostrophe(launcherDirectory)}
deadline=$((SECONDS + ${LAUNCHER_WAIT_SECONDS}))
while (( SECONDS <= deadline )); do
  launcher="$launcher_dir/${INSTALLED_ENDPOINT_NAME}"
  if [[ -f "$launcher" && -x "$launcher" ]]; then
    exec "$launcher" "$@"
  fi
  sleep 0.1
done
printf 'Mio CLI is not ready; reopen Mio or register the CLI again.\\n' >&2
exit 1
`
}

import { createHash } from 'node:crypto'
import { access, open, readFile, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  MIOD_MOBILE_WEB_MANIFEST,
  MIOD_SERVER_TARGET_FILENAME,
  MIOD_VERSION,
  miodArtifactFilenames,
  miodMobileWebAssetFilenames
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import {
  COMPAT_SERVER_TARGETS,
  SERVER_TARGETS
} from '../../../shared/node-runtime/node-runtime-pin'
import { miodAgentBrowserNativeName } from '../../../shared/remote-runtime/miod-distribution/miod-agent-browser-name'

const PREFETCH_FILES = 8
const READ_BYTES = 512 * 1024

/** Hash installed bytes in the build's order; a version marker is not proof of delivery. */
export async function readMiodArtifactIdentity(directory: string): Promise<string> {
  const filenames = await listMiodArtifactFilenames(directory)
  const digest = await readMiodArtifactDigest(
    filenames.map((filename) => join(directory, filename))
  )
  return `${MIOD_VERSION}+${digest}`
}

export async function readMiodArtifactDigest(
  paths: readonly string[],
  verify?: (index: number, sha256: string | null) => void
): Promise<string> {
  const buffers = Array.from({ length: Math.min(PREFETCH_FILES, paths.length) }, () =>
    Buffer.allocUnsafe(READ_BYTES)
  )
  const hash = createHash('sha256')
  for (let start = 0; start < paths.length; start += PREFETCH_FILES) {
    const batch = paths.slice(start, start + PREFETCH_FILES)
    const opened: FileHandle[] = []
    try {
      const files = await Promise.allSettled(
        batch.map(async (path, index) => {
          const file = await open(path, 'r')
          opened.push(file)
          const buffer = buffers[index]
          const { bytesRead } = await file.read(buffer)
          return { file, buffer, bytesRead }
        })
      )
      for (const [index, result] of files.entries()) {
        const own = verify && createHash('sha256')
        try {
          if (result.status === 'rejected') {
            throw result.reason
          }
          const { file, buffer, bytesRead } = result.value
          let length = bytesRead
          while (length > 0) {
            const bytes = buffer.subarray(0, length)
            hash.update(bytes)
            own?.update(bytes)
            length = (await file.read(buffer)).bytesRead
          }
        } catch (error) {
          verify?.(start + index, null)
          throw error
        }
        if (own) {
          verify?.(start + index, own.digest('hex'))
        }
      }
    } finally {
      await Promise.all(opened.map((file) => file.close()))
    }
  }
  return hash.digest('hex').slice(0, 12)
}

/** The installed files the artifact identity covers, in the build's order. */
export async function listMiodArtifactFilenames(directory: string): Promise<string[]> {
  const target = z
    .enum([...SERVER_TARGETS, ...COMPAT_SERVER_TARGETS])
    .parse((await readFile(join(directory, MIOD_SERVER_TARGET_FILENAME), 'utf8')).trim())
  const platform = target.startsWith('win32-')
    ? 'win32'
    : target.startsWith('darwin-')
      ? 'darwin'
      : 'linux'
  const browser = miodAgentBrowserNativeName(
    platform,
    target.split('-')[1] ?? '',
    target.endsWith('-musl') ? 'musl' : 'glibc'
  )
  const mobileWebAssets = await readFile(join(directory, MIOD_MOBILE_WEB_MANIFEST), 'utf8').then(
    (text) => miodMobileWebAssetFilenames(text),
    () => []
  )
  const filenames = miodArtifactFilenames(target, mobileWebAssets)
  if (
    await access(join(directory, browser)).then(
      () => true,
      () => false
    )
  ) {
    filenames.push(browser)
  }
  return filenames
}

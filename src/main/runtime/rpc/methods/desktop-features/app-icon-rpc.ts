import { readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { getAppEnvironment } from '../../../../../shared/app-lifecycle/app-environment'
import {
  CUSTOM_APP_ICON_MAX_BYTES,
  CUSTOM_APP_ICON_MAX_SIDE,
  CUSTOM_APP_ICON_MIN_SIDE,
  type CustomAppIconImportResult
} from '../../../../../shared/app-lifecycle/identity/app-icon'
import { AppIconImportParams } from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'

const CUSTOM_ICON_PNG = 'custom-app-icon.png'
const CUSTOM_ICON_JPG = 'custom-app-icon.jpg'

type DecodedDimensions = {
  width: number
  height: number
  mime: 'image/png' | 'image/jpeg'
}

function readPngDimensions(bytes: Buffer): DecodedDimensions | null {
  if (bytes.length < 24) {
    return null
  }
  const sig = bytes.subarray(0, 8)
  if (
    sig[0] !== 0x89 ||
    sig[1] !== 0x50 ||
    sig[2] !== 0x4e ||
    sig[3] !== 0x47 ||
    sig[4] !== 0x0d ||
    sig[5] !== 0x0a ||
    sig[6] !== 0x1a ||
    sig[7] !== 0x0a
  ) {
    return null
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    mime: 'image/png'
  }
}

function readJpegDimensions(bytes: Buffer): DecodedDimensions | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null
  }
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null
    }
    let marker = bytes[offset + 1]
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1
      marker = bytes[offset + 1]
    }
    if (marker === 0xd9 || marker === 0xda) {
      break
    }
    const segmentLength = bytes.readUInt16BE(offset + 2)
    if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) {
      return null
    }
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    if (isSof && offset + 9 <= bytes.length) {
      return {
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
        mime: 'image/jpeg'
      }
    }
    offset += 2 + segmentLength
  }
  return null
}

export function decodeCustomAppIconDimensions(bytes: Buffer): DecodedDimensions | null {
  return readPngDimensions(bytes) ?? readJpegDimensions(bytes)
}

function iconStoragePaths(): { png: string; jpg: string } {
  const userData = getAppEnvironment().getPath('userData')
  return {
    png: join(userData, CUSTOM_ICON_PNG),
    jpg: join(userData, CUSTOM_ICON_JPG)
  }
}

export const APP_ICON_RPC_METHODS = [
  workspaceMethod('appIcon.readCustomPreview', null, async (): Promise<string | null> => {
    const paths = iconStoragePaths()
    for (const [filePath, mime] of [
      [paths.png, 'image/png'],
      [paths.jpg, 'image/jpeg']
    ] as const) {
      try {
        const bytes = await readFile(filePath)
        if (bytes.length > 0 && bytes.length <= CUSTOM_APP_ICON_MAX_BYTES) {
          return `data:${mime};base64,${bytes.toString('base64')}`
        }
      } catch {
        // Try next extension
      }
    }
    return null
  }),
  hostAdminMethod(
    'appIcon.importCustom',
    AppIconImportParams,
    async (params): Promise<CustomAppIconImportResult> => {
      const extension = extname(params.filePath).toLowerCase()
      if (extension !== '.png' && extension !== '.jpg' && extension !== '.jpeg') {
        return { ok: false, code: 'unsupportedFormat' }
      }
      let fileStat
      try {
        fileStat = await stat(params.filePath)
      } catch {
        return { ok: false, code: 'unreadable' }
      }
      if (!fileStat.isFile()) {
        return { ok: false, code: 'unreadable' }
      }
      if (fileStat.size > CUSTOM_APP_ICON_MAX_BYTES) {
        return { ok: false, code: 'tooLarge' }
      }
      let bytes: Buffer
      try {
        bytes = await readFile(params.filePath)
      } catch {
        return { ok: false, code: 'unreadable' }
      }
      const dims = decodeCustomAppIconDimensions(bytes)
      if (!dims) {
        return { ok: false, code: 'undecodable' }
      }
      if (dims.width !== dims.height) {
        return { ok: false, code: 'notSquare' }
      }
      if (dims.width < CUSTOM_APP_ICON_MIN_SIDE) {
        return { ok: false, code: 'tooSmall' }
      }
      if (dims.width > CUSTOM_APP_ICON_MAX_SIDE) {
        return { ok: false, code: 'tooBig' }
      }
      const paths = iconStoragePaths()
      const targetPath = dims.mime === 'image/png' ? paths.png : paths.jpg
      const stalePath = dims.mime === 'image/png' ? paths.jpg : paths.png
      try {
        await mkdir(getAppEnvironment().getPath('userData'), { recursive: true })
        await writeFile(targetPath, bytes)
        await rm(stalePath, { force: true }).catch(() => undefined)
        return {
          ok: true,
          previewDataUrl: `data:${dims.mime};base64,${bytes.toString('base64')}`
        }
      } catch {
        return { ok: false, code: 'saveFailed' }
      }
    }
  ),
  hostAdminMethod('appIcon.removeCustom', null, async () => {
    const paths = iconStoragePaths()
    await Promise.all([
      rm(paths.png, { force: true }).catch(() => undefined),
      rm(paths.jpg, { force: true }).catch(() => undefined)
    ])
    return { ok: true as const }
  })
]

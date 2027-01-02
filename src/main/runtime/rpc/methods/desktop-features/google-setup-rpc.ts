import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { GOOGLE_CLIENT_FILE_MAX_BYTES } from '../../../../../shared/google/google-client-config'
import type {
  GoogleSetupFileResult,
  GoogleSetupFoundKey
} from '../../../../../shared/google/google-setup-ipc-types'
import { parseGoogleClientFile } from '../../../../google/google-client-file'
import { GOOGLE_KEY_FILE_NAME } from '../../../../google/google-key-download-watch'
import {
  GoogleSetupFindDownloadedKeyParams,
  GoogleSetupReadClientFileParams,
  GoogleSetupSaveAppFileParams
} from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'

function downloadsDir(): string {
  return join(homedir(), 'Downloads')
}

async function readClientJsonFile(filePath: string): Promise<GoogleSetupFileResult> {
  try {
    const info = await stat(filePath)
    if (!info.isFile()) {
      return { ok: false, message: 'Selected path is not a file.' }
    }
    if (info.size > GOOGLE_CLIENT_FILE_MAX_BYTES) {
      return { ok: false, message: 'This file is too large to be a Google app file.' }
    }
    const text = await readFile(filePath, 'utf8')
    const parsed = parseGoogleClientFile(text)
    if (!parsed.ok) {
      return { ok: false, message: parsed.message }
    }
    return { ok: true, text }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Could not read the selected file.'
    }
  }
}

export const GOOGLE_SETUP_RPC_METHODS = [
  workspaceMethod('googleSetup.downloadsDir', null, async () => downloadsDir()),
  workspaceMethod(
    'googleSetup.readClientFile',
    GoogleSetupReadClientFileParams,
    async (params): Promise<GoogleSetupFileResult> => readClientJsonFile(params.filePath)
  ),
  hostAdminMethod(
    'googleSetup.saveAppFile',
    GoogleSetupSaveAppFileParams,
    async (params): Promise<boolean> => {
      await writeFile(params.filePath, params.text, 'utf8')
      return true
    }
  ),
  workspaceMethod(
    'googleSetup.findDownloadedKey',
    GoogleSetupFindDownloadedKeyParams,
    async (params): Promise<GoogleSetupFoundKey | null> => {
      const dir = downloadsDir()
      let entries: string[]
      try {
        entries = await readdir(dir)
      } catch {
        return null
      }
      const candidates: { name: string; filePath: string; mtimeMs: number }[] = []
      for (const name of entries) {
        if (!GOOGLE_KEY_FILE_NAME.test(name)) {
          continue
        }
        const filePath = join(dir, name)
        const info = await stat(filePath).catch(() => null)
        if (
          !info?.isFile() ||
          info.mtimeMs < params.since ||
          info.size > GOOGLE_CLIENT_FILE_MAX_BYTES
        ) {
          continue
        }
        candidates.push({ name, filePath, mtimeMs: info.mtimeMs })
      }
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
      for (const candidate of candidates) {
        const text = await readFile(candidate.filePath, 'utf8').catch(() => null)
        if (!text) {
          continue
        }
        const parsed = parseGoogleClientFile(text)
        if (!parsed.ok) {
          continue
        }
        if (params.projectId && parsed.projectId && parsed.projectId !== params.projectId) {
          continue
        }
        return { name: candidate.name, text, modifiedAt: candidate.mtimeMs }
      }
      return null
    }
  )
]

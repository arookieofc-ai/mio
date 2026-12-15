import { link, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpenFile } from '../types/open-file'
import { findEditorFileAlias } from './local-editor-file-alias'

let root: string

function file(name: string): OpenFile {
  const filePath = join(root, name)
  return {
    id: filePath,
    filePath,
    relativePath: basename(filePath),
    worktreeId: 'local',
    language: 'markdown',
    isDirty: true,
    mode: 'edit'
  }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mio-editor-identity-'))
  vi.stubGlobal('window', {
    api: {
      fs: {
        async stat({
          filePath,
          includeFileIdentity
        }: {
          filePath: string
          includeFileIdentity?: boolean
        }) {
          const entry = await stat(filePath, { bigint: true })
          return { fileIdentity: includeFileIdentity ? `${entry.dev}:${entry.ino}` : undefined }
        }
      }
    }
  })
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

it('only reuses a Unicode-equivalent draft when both paths identify the same file', async () => {
  const original = file('Café.md')
  const alternate = file(original.relativePath.normalize('NFD'))
  const resolve = () =>
    findEditorFileAlias(
      alternate,
      [original],
      () => true,
      () => true
    )
  await writeFile(original.filePath, 'a')
  if (!(await stat(alternate.filePath).catch(() => undefined))) {
    await writeFile(alternate.filePath, 'b')
    expect(await resolve()).toBeUndefined()
    await rm(alternate.filePath)
    await link(original.filePath, alternate.filePath)
  }
  expect(await resolve()).toBe(original)
})

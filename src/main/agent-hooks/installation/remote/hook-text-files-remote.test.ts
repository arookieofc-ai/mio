import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { localDiskSftp } from './local-disk-sftp.test-fixture'
import { writeTextFileRemoteAtomic } from './hook-text-files-remote'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mio-remote-hooks-cas-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

it('creates a missing remote config at most once when two installs race', async () => {
  const target = `${dir}/hooks.json`
  const results = await Promise.all([
    writeTextFileRemoteAtomic(localDiskSftp(), target, 'A', { computedFrom: null }),
    writeTextFileRemoteAtomic(localDiskSftp(), target, 'B', { computedFrom: null })
  ])

  expect(results.filter((wrote) => wrote)).toHaveLength(1)
  expect(['A', 'B']).toContain(readFileSync(target, 'utf8'))
})

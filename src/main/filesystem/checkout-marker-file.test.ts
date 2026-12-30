import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_GITFILE_BYTES } from '../../shared/git/metadata/gitdir-marker-payload'
import { readCheckoutMarkerFile } from './checkout-marker-file'

describe('checkout marker bounds', () => {
  it('rejects a marker that grows beyond Git’s size limit', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mio-checkout-marker-'))
    const markerPath = join(directory, '.git')
    try {
      const marker = 'gitdir: /repo/.git/worktrees/feature\n'
      await writeFile(markerPath, marker)
      const validEntry = await lstat(markerPath, { bigint: true })
      await expect(readCheckoutMarkerFile(markerPath, validEntry)).resolves.toEqual({
        kind: 'file',
        gitdir: '/repo/.git/worktrees/feature'
      })

      await writeFile(markerPath, `${marker}${'x'.repeat(MAX_GITFILE_BYTES)}`)
      const oversizedEntry = await lstat(markerPath, { bigint: true })
      await expect(readCheckoutMarkerFile(markerPath, oversizedEntry)).resolves.toEqual({
        kind: 'other'
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

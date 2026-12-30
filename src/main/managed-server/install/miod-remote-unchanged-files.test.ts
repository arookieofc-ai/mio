// Changed-only uploads silently fall back to a full one; these pin the decisions that keep reused bytes honest.
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import {
  copyBatches,
  listMiodBundleForReuse,
  mayReuseInstalledMiodSlot,
  parseNewestOtherSlot,
  verifiedCopies
} from './miod-remote-unchanged-files'

const SLOT = 'miod-0.1.0+0123456789abcdef'

let root = ''

async function writeTree(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, path), contents)
  }
}

function sha256(contents: string): string {
  return createHash('sha256').update(contents).digest('hex')
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'miod-reuse-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('reusing an installed miod slot', () => {
  it('reuses only a Linux slot uploaded over SSH, never WSL or Windows', () => {
    expect(mayReuseInstalledMiodSlot(getRemoteHostPlatform('linux-x64'), undefined)).toBe(true)
    expect(mayReuseInstalledMiodSlot(getRemoteHostPlatform('linux-x64'), true)).toBe(false)
    expect(mayReuseInstalledMiodSlot(getRemoteHostPlatform('win32-x64'), undefined)).toBe(false)
    expect(mayReuseInstalledMiodSlot(getRemoteHostPlatform('darwin-arm64'), undefined)).toBe(false)
  })

  it('lists bundles whose filenames contain underscores, but refuses any unsafe name', async () => {
    // Underscores are ordinary miod names (node-pty ships conpty_console_list_agent.js).
    await writeTree(join(root, 'bundle'), {
      'miod.js': 'launcher',
      'node_modules/node-pty/lib/conpty_console_list_agent.js': 'agent'
    })
    expect(await listMiodBundleForReuse(join(root, 'bundle'))).not.toBeNull()

    await writeFile(join(root, 'bundle', 'has space.js'), 'unsafe')
    expect(await listMiodBundleForReuse(join(root, 'bundle'))).toBeNull()
  })

  it('reads only a completed miod slot, which GC may still collect', () => {
    const output = [
      'some login banner',
      `MIO_NEWEST_SLOT ${SLOT}`,
      '12 ./miod.js',
      '3 ./out/cli/index.js',
      // Paths are reported by `find .`, so a bare name never counts.
      '7 bare-name.js'
    ].join('\n')
    const slot = parseNewestOtherSlot(output)
    expect(slot?.name).toBe(SLOT)
    expect(slot?.sizes.get('miod.js')).toBe(12)
    expect(slot?.sizes.get('bare-name.js')).toBeUndefined()
    expect(parseNewestOtherSlot(null)).toBeNull()
  })

  it('accepts a copy only when its finished bytes and execute bit both match', () => {
    const files = [
      { path: 'miod.js', size: 2, executable: false, sha256: sha256('ok') },
      { path: 'bin/mio-provider-exec', size: 2, executable: true, sha256: sha256('ex') }
    ]
    const complete = [
      `${files[0].sha256}  miod.js`,
      `${files[1].sha256}  bin/mio-provider-exec`,
      'x  bin/mio-provider-exec',
      'MIO_COPIES_DONE'
    ].join('\n')
    expect(verifiedCopies(complete, files)).toEqual(new Set(['miod.js', 'bin/mio-provider-exec']))

    // A missing execute marker means the copy is re-uploaded, not trusted.
    const withoutExec = complete.replace('x  bin/mio-provider-exec\n', '')
    expect(verifiedCopies(withoutExec, files)).toEqual(new Set(['miod.js']))
    // Without the final marker the host never confirmed the batch.
    expect(verifiedCopies(complete.replace('\nMIO_COPIES_DONE', ''), files).size).toBe(0)
    expect(verifiedCopies(null, files).size).toBe(0)
  })

  it('sends the largest files first so a slow copy does not hold up known changes', () => {
    const input = copyBatches([
      { path: 'a.js', size: 5, executable: false },
      { path: 'big.js', size: 2_000_000, executable: false },
      { path: 'out/small.js', size: 1, executable: false }
    ])
    const [folders, firstBatch] = input.split('\n')
    expect(folders.split(' ')).toEqual(expect.arrayContaining(['.', 'out']))
    expect(firstBatch.split(' ')[0]).toBe('big.js')
    expect(input.endsWith('\n\n')).toBe(true)
  })
})

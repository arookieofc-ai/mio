import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { acpFileMentionLinks } from './acp-file-mention-links'

it('links adjacent ACP file mentions while preserving literal list names', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-acp-file-mentions-'))
  try {
    await writeFile(join(root, 'recap.txt'), 'recap')
    await writeFile(join(root, 'own.txt'), 'own')
    await writeFile(join(root, 'notes.txt'), 'decoy')
    await writeFile(join(root, 'my @notes.txt here'), 'notes')
    const links = await acpFileMentionLinks(
      ['Compare @recap.txt,@own.txt、@"my @notes.txt here"'],
      root,
      1024
    )
    expect(links.flatMap((block) => (block.type === 'resource_link' ? [block.name] : []))).toEqual([
      'recap.txt',
      'own.txt',
      'my @notes.txt here'
    ])

    await writeFile(join(root, 'recap.txt,@own.txt'), 'one file')
    await writeFile(join(root, 'own.txt!'), 'punctuated')
    const mixed = await acpFileMentionLinks(
      ['@own.txt!,@notes.txt,@recap.txt,@own.txt,@recap.txt'],
      root,
      1024
    )
    expect(mixed.flatMap((block) => (block.type === 'resource_link' ? [block.name] : []))).toEqual([
      'own.txt!',
      'notes.txt',
      'recap.txt,@own.txt',
      'recap.txt'
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

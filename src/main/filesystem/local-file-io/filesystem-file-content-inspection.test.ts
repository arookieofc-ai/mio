import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_TEXT_FILE_SIZE, readLocalFileContent } from './filesystem-file-content-inspection'

describe('readLocalFileContent size limits', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mio-binary-probe-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('classifies a large NUL-prefixed binary instead of refusing it at the text limit', async () => {
    const binary = path.join(dir, 'deck.pptx')
    await writeFile(binary, '')
    await truncate(binary, MAX_TEXT_FILE_SIZE + 1)
    expect((await readLocalFileContent(binary)).isBinary).toBe(true)
  })
})

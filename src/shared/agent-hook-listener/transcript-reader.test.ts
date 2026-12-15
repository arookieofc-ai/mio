import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFirstTranscriptRecord } from './transcript-reader'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('readFirstTranscriptRecord', () => {
  it.skipIf(process.platform === 'win32')('refuses to follow a symlinked transcript file', () => {
    const root = mkdtempSync(join(tmpdir(), 'mio-transcript-reader-'))
    roots.push(root)
    const target = join(root, 'target.jsonl')
    writeFileSync(target, '{"role":"user","content":"sensitive"}\n')
    const link = join(root, 'transcript.jsonl')
    symlinkSync(target, link)

    expect(readFirstTranscriptRecord(link)).toBeUndefined()
  })
})

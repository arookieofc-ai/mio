import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { publishGzipUsageCache } from './usage-cache-gzip'

let directory: string

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mio-usage-cache-gzip-'))
})

afterEach(() => {
  rmSync(directory, { recursive: true, force: true })
})

describe('publishGzipUsageCache plain-size limit', () => {
  it('refuses gzip when initial buffered chunks exceed maxPlainBytes', async () => {
    const singleFile = join(directory, 'single-over-limit.json')
    expect(await publishGzipUsageCache(singleFile, ['x'.repeat(100_000)], 80_000)).toBe(false)
    expect(existsSync(singleFile)).toBe(false)

    const twoChunkFile = join(directory, 'two-chunk-over-limit.json')
    expect(
      await publishGzipUsageCache(twoChunkFile, ['x'.repeat(40_000), 'y'.repeat(50_000)], 80_000)
    ).toBe(false)
    expect(existsSync(twoChunkFile)).toBe(false)

    const utf8File = join(directory, 'utf8-over-limit.json')
    expect(await publishGzipUsageCache(utf8File, ['é'.repeat(45_000)], 80_000)).toBe(false)
    expect(existsSync(utf8File)).toBe(false)
  })

  it('publishes gzip when initial buffered chunks match maxPlainBytes', async () => {
    const file = join(directory, 'exact-limit.json')
    expect(await publishGzipUsageCache(file, ['x'.repeat(80_000)], 80_000)).toBe(true)
    expect(existsSync(file)).toBe(true)
  })
})

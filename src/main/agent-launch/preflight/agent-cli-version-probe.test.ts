import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  checkAgentCliVersion,
  invalidateAgentCliVersionCache,
  readAgentCliVersion
} from './agent-cli-version-probe'

// Root and Windows ignore POSIX mode bits.
const modeBitsEnforced = process.platform !== 'win32' && process.getuid?.() !== 0

describe.runIf(modeBitsEnforced)('checkAgentCliVersion in a denied folder', () => {
  let root: string

  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    root = await mkdtemp(join(tmpdir(), 'mio-cli-version-'))
    await mkdir(join(root, 'locked'), 0o000)
    await mkdir(join(root, 'unlistable'), 0o311)
    await writeFile(join(root, 'not-executable'), '#!/bin/sh\necho 1.0.0\n', { mode: 0o644 })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(['locked', 'unlistable'].map((name) => chmod(join(root, name), 0o755)))
    await rm(root, { recursive: true, force: true })
  })

  it('blames the folder only when the probe cannot enter it', async () => {
    const program = process.execPath
    expect(await checkAgentCliVersion({ program, cwd: join(root, 'locked') }, [])).toEqual({
      status: 'cwdAccessDenied',
      version: null
    })
    // Entering needs search permission alone, so here the non-executable agent is at fault.
    const unlistable = join(root, 'unlistable')
    expect(
      await checkAgentCliVersion({ program: join(root, 'not-executable'), cwd: unlistable }, [])
    ).toEqual({
      status: 'missing',
      version: null
    })
  })
})

describe('readAgentCliVersion caching', () => {
  let root: string

  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    root = await mkdtemp(join(tmpdir(), 'mio-cli-version-cache-'))
  })

  afterEach(async () => {
    invalidateAgentCliVersionCache()
    vi.restoreAllMocks()
    await rm(root, { recursive: true, force: true })
  })

  it('shares one --version spawn, caches it, and re-probes after invalidation', async () => {
    const counter = join(root, 'count.txt')
    const script = join(root, 'fake-cli.mjs')
    await writeFile(
      script,
      `import { appendFileSync } from 'node:fs'\n` +
        `appendFileSync(${JSON.stringify(counter)}, '1\\n')\n` +
        `console.log('1.2.3')\n`
    )
    const input = { program: process.execPath, prefixArgs: [script] }
    const [first, second] = await Promise.all([
      readAgentCliVersion(input),
      readAgentCliVersion(input)
    ])
    expect(first).toEqual({ version: '1.2.3' })
    expect(second).toEqual({ version: '1.2.3' })
    expect(await readAgentCliVersion(input)).toEqual({ version: '1.2.3' })
    expect((await readFile(counter, 'utf8')).trim().split('\n')).toHaveLength(1)

    invalidateAgentCliVersionCache()
    expect(await readAgentCliVersion(input)).toEqual({ version: '1.2.3' })
    expect((await readFile(counter, 'utf8')).trim().split('\n')).toHaveLength(2)
  })

  it('shares and caches an ENOENT probe, then re-probes after invalidation', async () => {
    const warn = vi.mocked(console.warn)
    const input = { program: join(root, 'not-installed-cli') }
    const [first, second] = await Promise.all([
      readAgentCliVersion(input),
      readAgentCliVersion(input)
    ])
    expect(first).toEqual({ version: null, started: false })
    expect(second).toEqual({ version: null, started: false })
    expect(await readAgentCliVersion(input)).toEqual({ version: null, started: false })
    expect(warn).toHaveBeenCalledTimes(1)

    invalidateAgentCliVersionCache()
    expect(await readAgentCliVersion(input)).toEqual({ version: null, started: false })
    expect(warn).toHaveBeenCalledTimes(2)
  })
})

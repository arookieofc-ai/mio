import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, expect, it } from 'vitest'
import { assertCodexReplayAccount, codexReplayAccount } from './codex-replay-account'

it('rejects a relaunch after login replacement or changes to the prepared config or folder', async () => {
  const home = await mkdtemp(join(tmpdir(), 'mio-replay-'))
  try {
    const auth = join(home, 'auth.json')
    expect(await codexReplayAccount(home, home)).toBeUndefined()
    await writeFile(auth, '{}')
    const first = await codexReplayAccount(home, home)
    assert(first)
    await assertCodexReplayAccount(first, home, home)
    await expect(assertCodexReplayAccount(first, home, tmpdir())).rejects.toThrow()
    await expect(assertCodexReplayAccount({ ...first }, home, home)).rejects.toThrow()
    await rename(auth, join(home, 'old.json'))
    await writeFile(auth, '{}')
    await expect(assertCodexReplayAccount(first, home, home)).rejects.toThrow()
    const next = await codexReplayAccount(home, home)
    assert(next)
    await writeFile(join(home, 'config.toml'), '')
    await expect(assertCodexReplayAccount(next, home, home)).rejects.toThrow()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

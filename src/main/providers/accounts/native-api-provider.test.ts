import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { assertApiProviderReady, getApiProvider, writeApiProvider } from './native-api-provider'

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'mio-native-api-'))
})

afterEach(() => removeTree(home))

it.each(['claude', 'codex'] as const)(
  'keeps a %s key bound to its endpoint and retires orphaned credentials after publication',
  async (provider) => {
    const accountId = '47a34697-ab3d-4ad2-b190-c8aefc361f15'
    const baseUrl = 'https://work.example/v1'
    await writeApiProvider(provider, home, {
      label: 'Work',
      baseUrl,
      models: ['first'],
      apiKey: 'original-key'
    })
    const directory = join(home, '.mio-api')
    const abandoned = 'd9c2a5ca-b3f4-4906-bb31-ad9a75c81253'
    await writeFile(join(directory, `${abandoned}.key`), 'retired-key')
    await writeFile(join(directory, `${abandoned}.json`), '{}')
    await writeFile(join(directory, 'other.json'), '{}')
    const before = await readdir(directory)
    const edit = { accountId, baseUrl, models: ['next', 'first'] }
    await expect(
      writeApiProvider(provider, home, { ...edit, baseUrl: 'https://other.example/v1' })
    ).rejects.toThrow(/new API key/)
    expect(await readdir(directory)).toEqual(before)
    assertApiProviderReady(provider, home)

    await writeApiProvider(provider, home, edit)
    assertApiProviderReady(provider, home)
    expect(getApiProvider(provider, home)).toEqual({ baseUrl, models: ['next', 'first'] })
    const after = await readdir(directory)
    expect(after.filter((name) => before.includes(name))).toEqual(['other.json'])
    const keys = after.filter((name) => name.endsWith('.key'))
    expect(keys).toHaveLength(1)
    expect(await readFile(join(directory, keys[0]), 'utf8')).toBe('original-key')
  }
)

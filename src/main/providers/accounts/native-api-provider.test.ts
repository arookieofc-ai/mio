import type * as NodeFsPromises from 'node:fs/promises'
import { mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { assertApiProviderReady, getApiProvider, writeApiProvider } from './native-api-provider'

const publishRace = vi.hoisted((): { beforeStagedRemoval?: () => Promise<void> } => ({}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFsPromises>()
  const rm: typeof actual.rm = async (path, options) => {
    if (typeof path === 'string' && publishRace.beforeStagedRemoval) {
      const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
      if (name.startsWith('.') && name.endsWith('.tmp')) {
        const hook = publishRace.beforeStagedRemoval
        publishRace.beforeStagedRemoval = undefined
        await hook()
        throw Object.assign(new Error('temporary file is locked'), { code: 'EBUSY' })
      }
    }
    return actual.rm(path, options)
  }
  return { ...actual, rm }
})

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'mio-native-api-'))
})

afterEach(async () => {
  publishRace.beforeStagedRemoval = undefined
  await removeTree(home)
})

it('retires only unreferenced revisions in a home shared by both providers', async () => {
  const baseUrl = 'https://work.example/v1'
  for (const provider of ['claude', 'codex'] as const) {
    await writeApiProvider(provider, home, {
      label: provider,
      baseUrl,
      models: [provider],
      apiKey: `${provider}-key`
    })
  }
  await writeApiProvider('claude', home, {
    accountId: '47a34697-ab3d-4ad2-b190-c8aefc361f15',
    baseUrl,
    models: ['next']
  })
  await assertApiProviderReady('claude', home)
  await assertApiProviderReady('codex', home)
  expect(await getApiProvider('codex', home)).toEqual({ baseUrl, models: ['codex'] })
  expect(await readdir(join(home, '.mio-api'))).toHaveLength(3)
})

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
    await assertApiProviderReady(provider, home)

    await writeApiProvider(provider, home, edit)
    await assertApiProviderReady(provider, home)
    expect(await getApiProvider(provider, home)).toEqual({ baseUrl, models: ['next', 'first'] })
    const after = await readdir(directory)
    expect(after.filter((name) => before.includes(name))).toEqual(['other.json'])
    const keys = after.filter((name) => name.endsWith('.key'))
    expect(keys).toHaveLength(1)
    expect(await readFile(join(directory, keys[0]), 'utf8')).toBe('original-key')
  }
)

it.each(['claude', 'codex'] as const)(
  'serializes concurrent %s writes and leaves one complete revision',
  async (provider) => {
    const accountId = '47a34697-ab3d-4ad2-b190-c8aefc361f15'
    const baseUrl = 'https://work.example/v1'
    await writeApiProvider(provider, home, {
      label: 'Work',
      baseUrl,
      models: ['first'],
      apiKey: 'original-key'
    })

    await Promise.all(
      ['one', 'two', 'three'].map((model) =>
        writeApiProvider(provider, home, {
          accountId,
          baseUrl,
          models: [model],
          apiKey: `${model}-key`
        })
      )
    )

    await assertApiProviderReady(provider, home)
    expect(await getApiProvider(provider, home)).toEqual({ baseUrl, models: ['three'] })
    const files = await readdir(join(home, '.mio-api'))
    expect(files.filter((name) => name.endsWith('.tmp'))).toEqual([])
    expect(files.filter((name) => name.endsWith('.key'))).toHaveLength(1)
    expect(files.filter((name) => name.endsWith('.json'))).toHaveLength(
      provider === 'codex' ? 1 : 0
    )
    const key = files.find((name) => name.endsWith('.key'))!
    expect(await readFile(join(home, '.mio-api', key), 'utf8')).toBe('three-key')
  }
)

it.each(['claude', 'codex'] as const)(
  'keeps a %s revision that a concurrent config save still references',
  async (provider) => {
    const accountId = '47a34697-ab3d-4ad2-b190-c8aefc361f15'
    const baseUrl = 'https://work.example/v1'
    await writeApiProvider(provider, home, {
      label: 'Work',
      baseUrl,
      models: ['first'],
      apiKey: 'original-key'
    })
    const configPath = join(home, provider === 'claude' ? 'settings.json' : 'config.toml')
    let concurrentConfig = ''
    publishRace.beforeStagedRemoval = async () => {
      const current = await readFile(configPath, 'utf8')
      concurrentConfig =
        provider === 'claude'
          ? `${JSON.stringify(
              { ...JSON.parse(current), mcpServers: { demo: { command: 'demo' } } },
              null,
              2
            )}\n`
          : `${current}\n[mcp_servers.demo]\ncommand = "demo"\n`
      const replacement = `${configPath}.mio-test-edit`
      await writeFile(replacement, concurrentConfig)
      await rename(replacement, configPath)
    }

    await expect(
      writeApiProvider(provider, home, {
        accountId,
        baseUrl,
        models: ['next'],
        apiKey: 'next-key'
      })
    ).rejects.toThrow('temporary file is locked')

    expect(await readFile(configPath, 'utf8')).toBe(concurrentConfig)
    await assertApiProviderReady(provider, home)
    expect(await getApiProvider(provider, home)).toEqual({ baseUrl, models: ['next'] })
    const files = await readdir(join(home, '.mio-api'))
    expect(files.filter((name) => name.endsWith('.tmp'))).toEqual([])
  }
)

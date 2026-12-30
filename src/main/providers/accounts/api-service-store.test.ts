import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import {
  ApiServiceAction,
  ApiServiceReply,
  type ApiServiceSummary
} from '../../../shared/rpc-contract/accounts/api-service'
import { getManagedDataAccountService } from '../../managed-data-accounts/service'
import { isRecord } from '../../../shared/validation/is-record'
import { runApiServiceAction } from './api-service-operations'
import { manageApiServices } from './api-service-runtime'
import { manageServices } from './api-service-store'

let root: string
const secret = 'synthetic-secret-001'
const endpoints = { chat: 'https://one.example/v1', responses: 'https://two.example/v1' }
const create = {
  action: 'save' as const,
  label: 'Work',
  endpoints,
  models: ['first', 'second'],
  keys: [{ label: 'Shared', apiKey: secret }]
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mio-service-'))
  setAppEnvironment({
    getPath: () => root,
    getAppPath: () => root,
    getVersion: () => '1',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})

afterEach(async () => {
  await removeTree(root)
})

const emptyState = () => ({ accounts: [], activeAccountId: null })
function unexpectedSave(): never {
  throw new Error('Unexpected native account write.')
}
const services = {
  claudeAccounts: { listAccounts: emptyState, saveApiProvider: unexpectedSave },
  codexAccounts: { listAccounts: async () => emptyState(), saveApiProvider: unexpectedSave }
}

async function run(request: ApiServiceAction): Promise<ApiServiceReply> {
  const result = await manageApiServices(services, {
    target: { runtime: 'host', wslDistro: null },
    request: ApiServiceAction.parse(request)
  })
  expect(JSON.stringify(result)).not.toContain(secret)
  return ApiServiceReply.parse(result)
}

function ref({ id, revision }: ApiServiceSummary) {
  return { id, revision }
}

function edit(service: ApiServiceSummary, models: string[]) {
  return {
    ...create,
    models,
    previous: ref(service),
    keys: service.keys.map(({ id, label }) => ({ id, label }))
  }
}

it('keeps keys private, binds retained keys to their URLs and rejects stale writers', async () => {
  const service = (await run(create)).services![0]
  expect((await run({ action: 'list' })).services).toEqual([service])
  await expect(
    run({ ...edit(service, ['next']), endpoints: { chat: 'https://other.example/v1' } })
  ).rejects.toThrow('new keys')
  const results = await Promise.allSettled(['a', 'b'].map((model) => run(edit(service, [model]))))
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  const changed = (await run({ action: 'list' })).services![0]
  expect(changed.revision).not.toBe(service.revision)
  expect((await run({ action: 'restore', ...ref(changed) })).services![0].models).toEqual([
    'first',
    'second'
  ])
})

it('preserves the Magpie key protocol through preview, import, model listing and probing', async () => {
  const file = join(root, 'providers.json')
  await writeFile(
    file,
    JSON.stringify({
      providers: [
        {
          id: 'work',
          name: 'Work',
          ...endpoints,
          key: secret,
          keyName: 'Restricted',
          keyProtocol: 'chat',
          keys: [{ name: 'Responses', key: 'synthetic-secret-002', protocol: 'responses' }]
        }
      ]
    })
  )
  const directory = join(root, 'api-services')
  const preview = await manageServices(
    directory,
    { action: 'import', selection: { mode: 'preview' } },
    root
  )
  expect(JSON.stringify(preview)).not.toContain(secret)
  expect((await run({ action: 'list' })).services).toEqual([])
  const confirm = () =>
    manageServices(
      directory,
      { action: 'import', selection: { mode: 'import', ids: [preview.items![0].id] } },
      root
    )
  const service = (await confirm()).services![0]
  expect((await confirm()).items![0].status).toBe('skipped')
  expect(service.keys).toMatchObject([
    { label: 'Restricted', protocol: 'chat' },
    { label: 'Responses', protocol: 'responses' }
  ])
  const connection = { ...ref(service), protocol: 'chat' as const, keyId: service.keys[0].id }
  const urls: string[] = []
  const probe = (action: ApiServiceAction) =>
    runApiServiceAction(root, action, getManagedDataAccountService, async (url, init) => {
      urls.push(url)
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${secret}`)
      return Response.json(
        init.method === 'GET'
          ? { data: [{ id: 'first' }] }
          : { choices: [{ message: { role: 'assistant', content: 'pong' } }] }
      )
    })
  await expect(probe({ action: 'models', ...connection, protocol: 'responses' })).rejects.toThrow(
    'endpoint'
  )
  await expect(probe({ action: 'models', ...connection })).resolves.toEqual({ models: ['first'] })
  await expect(probe({ action: 'detect', model: 'first', ...connection })).resolves.toEqual({
    protocols: ['chat']
  })
  expect(urls).toEqual(['https://one.example/v1/models', 'https://one.example/v1/chat/completions'])
  await expect(run({ action: 'apply', agent: 'grok', ...connection })).rejects.toThrow(
    'at least one model'
  )
})

it('updates and restores the same isolated profiles without switching the selected login or overwriting drift', async () => {
  const service = (await run(create)).services![0]
  const profiles = getManagedDataAccountService()
  const apply = (agent: 'copilot' | 'grok' | 'opencode' | 'codex', version = service) =>
    run({
      action: 'apply',
      agent,
      ...ref(version),
      protocol: agent === 'copilot' ? 'responses' : 'chat',
      keyId: version.keys[0].id
    })
  await expect(apply('codex')).rejects.toThrow('compatible agent')
  for (const agent of ['copilot', 'grok', 'opencode'] as const) {
    await apply(agent)
    const { accounts, activeAccountId } = profiles.list(agent)
    expect(activeAccountId).toBeNull()
    expect(accounts).toMatchObject([{ credentialKind: 'api', apiServiceId: service.id }])
    await profiles.select(agent, accounts[0].id)
  }
  const copilot = join((await profiles.launchEnvironment('copilot')).COPILOT_HOME, 'providers.json')
  const grok = join((await profiles.launchEnvironment('grok')).GROK_HOME, 'config.toml')
  const openCode = (await profiles.launchEnvironment('opencode')).OPENCODE_CONFIG
  expect(JSON.parse(await readFile(copilot, 'utf8')).providers).toMatchObject([
    { wireApi: 'responses', baseUrl: endpoints.responses, apiKey: secret }
  ])
  const tables = parse(await readFile(grok, 'utf8')).model
  if (!isRecord(tables)) {
    throw new Error('Expected Grok model tables.')
  }
  expect(Object.values(tables)).toMatchObject([
    { model: 'first', api_backend: 'chat_completions' },
    { model: 'second' }
  ])
  expect(JSON.parse(await readFile(openCode, 'utf8')).model).toMatch(/\/first$/)
  const updated = (await run(edit(service, ['next']))).services![0]
  for (const agent of ['copilot', 'grok', 'opencode'] as const) {
    await apply(agent, updated)
  }
  expect(JSON.parse(await readFile(openCode, 'utf8')).model).toMatch(/\/next$/)
  await writeFile(grok, '# user change')
  await expect(profiles.launchEnvironment('grok')).rejects.toThrow('edited outside')
  await expect(profiles.select('grok', profiles.list('grok').accounts[0].id)).rejects.toThrow(
    'edited outside'
  )
  await profiles.remove('copilot', profiles.list('copilot').accounts[0].id)
  const result = await run({ action: 'restore', ...ref(updated) })
  expect(profiles.list('copilot').accounts).toEqual([])
  expect(result.restoredAgents).toEqual(['opencode'])
  expect(result.failedAgents).toEqual(['grok'])
  expect(await readFile(grok, 'utf8')).toBe('# user change')
  expect(JSON.parse(await readFile(openCode, 'utf8')).model).toMatch(/\/first$/)
  expect(profiles.list('opencode').accounts).toHaveLength(1)
  expect((await profiles.launchEnvironment('opencode')).OPENCODE_CONFIG).toBe(openCode)
  await expect(run({ action: 'remove', ...ref(result.services![0]) })).rejects.toThrow(
    'synced agent'
  )
})

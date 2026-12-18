import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { managedAccountLaunchEnvironment } from './launch-environment'
import { environmentForStructuredOpenCodeAccountHome } from '../opencode/accounts/opencode-structured-account-home'
import { ManagedDataAccountService } from './service'

let root: string
let service: ManagedDataAccountService
const profile = {
  label: 'Work',
  baseUrl: 'https://work.example/v1',
  models: ['team/coder', 'flash'],
  apiKey: 'private-work-key'
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mio-opencode-provider-'))
  service = new ManagedDataAccountService(root)
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it('rejects a redirected provider directory before creating a profile in its target', async () => {
  const target = join(root, 'other')
  mkdirSync(target)
  symlinkSync(target, join(root, 'opencode'), process.platform === 'win32' ? 'junction' : 'dir')
  await expect(service.saveOpenCodeProvider(profile)).rejects.toThrow()
  expect(readdirSync(target)).toEqual([])
})

it('keeps a saved key confined to its native account and endpoint across model edits', async () => {
  const saved = await service.saveOpenCodeProvider(profile)
  const accountId = saved.accounts[0].id
  const env = await service.launchEnvironment('opencode')
  const baseline = await environmentForStructuredOpenCodeAccountHome(
    { kind: 'opencode', locator: { kind: 'unmanaged' } },
    { managedAccounts: service, baseEnvironment: env }
  )
  expect(baseline).toEqual({})
  expect(JSON.stringify([env, saved, await service.getOpenCodeProvider(accountId)])).not.toContain(
    profile.apiKey
  )
  expect(readFileSync(join(root, 'opencode', 'accounts.json'), 'utf8')).not.toContain(
    profile.apiKey
  )
  const restarted = new ManagedDataAccountService(root)
  const edit = { accountId, baseUrl: profile.baseUrl, models: ['new-default', 'team/coder'] }
  await restarted.saveOpenCodeProvider(edit)
  const path = env.OPENCODE_CONFIG
  const contents = readFileSync(path, 'utf8')
  const config = JSON.parse(contents)
  const provider = saved.accounts[0].integrations[0]
  expect(config.$schema).toBe('https://opencode.ai/config.json')
  expect(config.model).toBe(`${provider}/new-default`)
  expect(config.provider[provider].options).toEqual({
    baseURL: 'https://work.example/v1',
    apiKey: 'private-work-key'
  })
  expect(await restarted.getOpenCodeProvider(accountId)).toEqual({
    baseUrl: 'https://work.example/v1',
    models: ['new-default', 'team/coder']
  })
  await expect(
    restarted.saveOpenCodeProvider({ ...edit, baseUrl: 'https://other.example/v1' })
  ).rejects.toThrow(/new API key/)
  expect(readFileSync(path, 'utf8')).toBe(contents)
  await restarted.saveOpenCodeProvider({ ...edit, apiKey: 'rotated-key' })
  expect(readFileSync(path, 'utf8')).not.toContain(profile.apiKey)
  await restarted.remove('opencode', accountId)
  expect(existsSync(path)).toBe(false)
})

it('never resumes on a different credential when the pinned provider file is corrupt', async () => {
  const first = await service.saveOpenCodeProvider(profile)
  const path = (await service.launchEnvironment('opencode')).OPENCODE_CONFIG
  const id = first.accounts[0].id
  await service.saveOpenCodeProvider({ ...profile, label: 'Personal', apiKey: 'personal-key' })
  const resume = () => managedAccountLaunchEnvironment(service, 'opencode', id)
  expect((await resume()).OPENCODE_CONFIG).toBe(path)
  writeFileSync(path, 'private-work-key is not JSON')
  await expect(resume()).rejects.toThrow(/^Cannot read this OpenCode account configuration\.$/)
  await service.remove('opencode', id)
  expect((await resume()).OPENCODE_CONFIG).toBe(
    (await service.launchEnvironment('opencode')).OPENCODE_CONFIG
  )
})

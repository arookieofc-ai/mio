import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  copilotIdentity,
  grokSubject,
  readNativeLogin
} from '../../managed-data-accounts/native-cli-credentials'
import type { MagpieDataAccount } from '../../managed-data-accounts/magpie-data-account'

type Login = Pick<MagpieDataAccount, 'sourceId' | 'label' | 'needsSignIn'>

export function magpieCopilotLogin(base: Login, host?: string): MagpieDataAccount {
  // Magpie's device grant isn't a Copilot CLI keychain entry.
  const [login, enterprise] = base.label.split('@')
  const domain = host || enterprise || 'github.com'
  try {
    const identity = copilotIdentity(JSON.stringify({ lastLoggedInUser: { login, host: domain } }))
    return { ...base, ...identity, provider: 'copilot', needsSignIn: true }
  } catch {
    return { ...base, provider: 'copilot', needsSignIn: true }
  }
}

async function grokHome(path: string): Promise<string | undefined> {
  if (!isAbsolute(path)) {
    return
  }
  const home = resolve(path)
  const cli = process.env.GROK_HOME || join(homedir(), '.grok')
  const root = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode-grok-auth')
  if (relative(cli, home) !== '') {
    if (relative(root, dirname(home)) !== '' || !/^[a-z0-9_-]+$/i.test(basename(home))) {
      return
    }
    if (!(await lstat(root)).isDirectory()) {
      return
    }
  }
  if ((await lstat(home)).isDirectory() && relative(home, await realpath(home)) === '') {
    return home
  }
  return undefined
}

export async function magpieGrokLogin(
  base: Login,
  path: string,
  accountId: string,
  access?: string
): Promise<MagpieDataAccount> {
  const magpieGrokSubject = accountId ? grokSubject(accountId) : undefined
  const pending = { ...base, provider: 'grok' as const, needsSignIn: true, magpieGrokSubject }
  if (base.needsSignIn) {
    return pending
  }
  try {
    const home = await grokHome(path)
    if (!home) {
      return pending
    }
    const login = await readNativeLogin('grok', home)
    if (!('session' in login)) {
      return pending
    }
    const { email, userId, accessToken } = login.session
    const expected = accountId || base.label
    const sameIdentity = expected === userId || expected.toLowerCase() === email?.toLowerCase()
    if (!sameIdentity && (accountId || access !== accessToken)) {
      return pending
    }
    return {
      ...base,
      provider: 'grok',
      magpieGrokSubject,
      nativeIdentity: login.nativeIdentity,
      data: login.data
    }
  } catch {
    return pending
  }
}

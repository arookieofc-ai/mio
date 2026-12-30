import { mkdir, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { json } from 'node:stream/consumers'
import {
  MagpieAccountImportParams,
  WslDataAccountParams
} from '../../../shared/rpc-contract/accounts/accounts-params'
import { isNativeCliAccountProvider } from '../../../shared/agent-accounts/managed-account-types'
import { nativeCliSignInErrorCode } from '../../../shared/agent-accounts/native-cli-sign-in'
import { signInNativeCli } from '../../managed-data-accounts/native-cli-sign-in'
import { ManagedDataAccountService } from '../../managed-data-accounts/service'
import { readMagpieCodexLogins } from './magpie-codex-account-import'
import { importMagpieDataAccounts } from './magpie-login-source'

async function runDataOperation(operation: string, distro: string) {
  const request =
    operation === 'manage'
      ? WslDataAccountParams.parse(await json(process.stdin))
      : operation === 'review'
        ? MagpieAccountImportParams.parse(await json(process.stdin))
        : null
  if (request && request.target.wslDistro !== distro) {
    throw new Error('Wrong WSL account target.')
  }
  const root = join(homedir(), '.mio')
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (!(await lstat(root)).isDirectory()) {
    throw new Error('Invalid WSL profile root.')
  }
  const directory = join(root, 'managed-data-accounts')
  const service = new ManagedDataAccountService(directory)
  if (operation === 'native-login') {
    const provider = process.argv[4]
    if (!isNativeCliAccountProvider(provider)) {
      throw new Error('Invalid CLI provider.')
    }
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGHUP', abort)
    process.once('SIGTERM', abort)
    process.stderr.on('error', abort)
    const env = {
      ...process.env,
      PATH: process.env.PATH?.split(':')
        .filter((entry) => !/^\/mnt\/[a-z]\//i.test(entry))
        .join(':')
    }
    return signInNativeCli(service, provider, env, {
      accountId: z.uuid().optional().parse(process.argv[5]),
      signal: controller.signal,
      onPrompt: (prompt) => process.stderr.write(`mio-login:${JSON.stringify(prompt)}\n`)
    }).catch((error: unknown) => ({
      error: nativeCliSignInErrorCode(error instanceof Error ? error.message : undefined)
    }))
  }
  if (!request) {
    return importMagpieDataAccounts(service)
  }
  if (!('request' in request)) {
    if (!request.review) {
      throw new Error('Missing Magpie selection.')
    }
    return importMagpieDataAccounts(service, undefined, request.review)
  }
  const action = request.request
  switch (action.action) {
    case 'list':
      return service.listAfterMutations(action.provider)
    case 'select':
      return service.select(action.provider, action.accountId)
    case 'remove':
      return service.remove(action.provider, action.accountId)
    case 'getOpenCodeProvider':
      return service.getOpenCodeProvider(action.accountId)
    case 'saveOpenCodeProvider':
      return service.saveOpenCodeProvider(action.settings)
  }
}

async function main(): Promise<void> {
  const [operation, distro] = process.argv.slice(2)
  if (
    !['read', 'import', 'review', 'manage', 'native-login'].includes(operation) ||
    !distro ||
    process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()
  ) {
    throw new Error('Invalid Magpie Codex account import request.')
  }
  const result =
    operation === 'read'
      ? await readMagpieCodexLogins({
          platform: 'linux',
          homeDir: homedir()
        })
      : await runDataOperation(operation, distro)
  process.stdout.write(JSON.stringify(result))
}

void main().catch(() => {
  console.error('Could not access WSL accounts.')
  process.exitCode = 1
})

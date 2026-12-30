import { realpath, mkdir, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import {
  ApiProvider,
  ProviderModelRequest,
  OpenCodeProviderReadParams,
  OpenCodeProviderSaveParams
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { ownsWslClaudeProfile } from '../../claude-accounts/profiles/wsl/claude-profile-wsl-ownership'
import { wslClaudeProfile } from '../../claude-accounts/profiles/wsl/claude-profile-wsl-paths'
import { MANAGED_HOME_MARKER } from '../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import { readPrivateProviderFile } from '../../credentials/private-provider-file'
import { assertApiProviderReady, getApiProvider, writeApiProvider } from './native-api-provider'
import { ApiServiceAction } from '../../../shared/rpc-contract/accounts/api-service'
import { ManagedDataAccountService } from '../../managed-data-accounts/service'
import { recordServiceBinding } from './api-service-store'
import { runApiServiceAction } from './api-service-operations'
import { requestProviderModels } from './provider-model-request'

async function assertGuestHome(
  provider: ApiProvider,
  distro: string,
  accountId: string,
  home: string
) {
  const userHome = homedir()
  if (
    !distro ||
    process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase() ||
    (await realpath(home)) !== home
  ) {
    throw new Error('Invalid WSL account location.')
  }
  if (provider === 'claude') {
    const { profile } = wslClaudeProfile(userHome, distro, accountId)
    if (home !== profile.home || !(await ownsWslClaudeProfile(profile, true))) {
      throw new Error('Invalid WSL Claude profile.')
    }
    return
  }
  const systemHome = await realpath(join(userHome, '.codex')).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  })
  if (
    home !== join(userHome, '.local/share/mio/codex-accounts', accountId, 'home') ||
    (systemHome && isPathInsideOrEqual(systemHome, home)) ||
    (await readPrivateProviderFile(join(home, MANAGED_HOME_MARKER))).trim() !== accountId
  ) {
    throw new Error('Invalid WSL Codex home.')
  }
}

async function main(): Promise<void> {
  const [operation, name, distro, id, home] = process.argv.slice(2)
  if (operation === 'services' || operation === 'record-binding') {
    const root = join(homedir(), '.mio')
    if (!distro || process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()) {
      throw new Error('Wrong WSL service target.')
    }
    await mkdir(root, { recursive: true, mode: 0o700 })
    if (!(await lstat(root)).isDirectory()) {
      throw new Error('Invalid WSL account root.')
    }
    const request = ApiServiceAction.parse(await json(process.stdin))
    if (operation === 'record-binding') {
      if (request.action !== 'apply' || (request.agent !== 'claude' && request.agent !== 'codex')) {
        throw new Error('Invalid service binding.')
      }
      await recordServiceBinding(join(root, 'api-services'), request)
      process.stdout.write('{}')
      return
    }
    const result = await runApiServiceAction(
      root,
      request,
      () => new ManagedDataAccountService(join(root, 'managed-data-accounts')),
      fetch
    )
    process.stdout.write(JSON.stringify(result))
    return
  }
  if (operation === 'models') {
    if (!distro || process.env.WSL_DISTRO_NAME?.toLowerCase() !== distro.toLowerCase()) {
      throw new Error('Wrong WSL model request target.')
    }
    const request = ProviderModelRequest.parse(await json(process.stdin))
    process.stdout.write(JSON.stringify(await requestProviderModels(request, fetch)))
    return
  }
  const provider = ApiProvider.parse(name)
  const { accountId } = OpenCodeProviderReadParams.parse({ accountId: id })
  await assertGuestHome(provider, distro, accountId, home)
  if (operation === 'read') {
    process.stdout.write(JSON.stringify(await getApiProvider(provider, home)))
  } else if (operation === 'check') {
    await assertApiProviderReady(provider, home)
  } else if (operation === 'save') {
    const settings = OpenCodeProviderSaveParams.parse(await json(process.stdin))
    if ('accountId' in settings && settings.accountId !== accountId) {
      throw new Error('Invalid account ID.')
    }
    await writeApiProvider(provider, home, settings)
  } else {
    throw new Error('Invalid account operation.')
  }
}

void main().catch(() => {
  // JSON and schema errors can quote the secret on stdin.
  console.error('Could not access the WSL API account. Check its location, settings and key.')
  process.exitCode = 1
})

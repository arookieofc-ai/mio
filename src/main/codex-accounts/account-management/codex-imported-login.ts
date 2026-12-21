import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Store } from '../../persistence/loading-store/store'
import type { CodexManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../../credentials/private-provider-file'
import { ISOLATED_CODEX_LOGIN } from '../../codex/configuration/settings/config-settings-promotion'
import {
  parseMagpieCodexLogin,
  type MagpieCodexAccountCandidate
} from '../../providers/accounts/magpie-codex-account-import'
import type { CodexManagedHomeLifecycle } from '../managed-homes/codex-managed-home-lifecycle'
import type { CodexManagedHomePath } from '../managed-homes/codex-managed-home-path'
import type { CodexAccountAddTarget } from './codex-account-service-types'

type ImportStore = Pick<Store, 'getSettings' | 'updateSettings' | 'flushPendingOrThrowAsync'>

function receipt(root: string, id: string): string {
  return join(root, `.magpie-${id}.pending`)
}

// A host login can be saved before the running Mio profile is ready to accept settings writes.
export async function stageCodexLogin(
  paths: CodexManagedHomePath,
  homes: CodexManagedHomeLifecycle,
  candidate: MagpieCodexAccountCandidate,
  target?: CodexAccountAddTarget
): Promise<CodexManagedAccount> {
  const id = randomUUID()
  const home = await homes.create(id, target)
  try {
    await homes.importAuthContents(candidate.authContents, home.managedHomePath, id)
    if (home.managedHomeRuntime === 'host') {
      await writePrivateProviderFile(receipt(paths.getRoot(), id), id)
    }
    return importedAccount(id, home, candidate)
  } catch (error) {
    await homes.removeUnlessUnproven(error, home.managedHomePath, id)
    throw error
  }
}

function importedAccount(
  id: string,
  home: Pick<
    CodexManagedAccount,
    'managedHomePath' | 'managedHomeRuntime' | 'wslDistro' | 'wslLinuxHomePath'
  >,
  candidate: MagpieCodexAccountCandidate
): CodexManagedAccount {
  const now = Date.now()
  return {
    ...home,
    id,
    ...candidate.identity,
    email: candidate.label,
    createdAt: now,
    updatedAt: now,
    lastAuthenticatedAt: now
  }
}

export async function registerCodexLogin(
  store: ImportStore,
  paths: CodexManagedHomePath,
  account: CodexManagedAccount
): Promise<void> {
  const accounts = store.getSettings().codexManagedAccounts
  if (!accounts.some((entry) => entry.id === account.id)) {
    store.updateSettings(
      { codexManagedAccounts: [...accounts, account] },
      { notifyListeners: true }
    )
  }
  await store.flushPendingOrThrowAsync()
  if (account.managedHomeRuntime === 'host') {
    await rm(receipt(paths.getRoot(), account.id), { force: true })
  }
}

export async function recoverCodexLogins(
  store: ImportStore,
  paths: CodexManagedHomePath
): Promise<void> {
  const root = paths.getRoot()
  for (const file of await readdir(root, { withFileTypes: true })) {
    const id = /^\.magpie-(.+)\.pending$/.exec(file.name)?.[1]
    if (!id || !file.isFile() || !z.uuid().safeParse(id).success) {
      continue
    }
    try {
      if ((await readPrivateProviderFile(receipt(root, id))) !== id) {
        continue
      }
      const accounts = store.getSettings().codexManagedAccounts
      if (accounts.some((account) => account.id === id)) {
        await rm(receipt(root, id), { force: true })
        continue
      }
      const home = paths.assertHostOwnership(join(root, id, 'home'), id)
      if ((await readPrivateProviderFile(join(home, ISOLATED_CODEX_LOGIN))) !== id) {
        continue
      }
      const auth: unknown = JSON.parse(await readPrivateProviderFile(join(home, 'auth.json')))
      const candidate = parseMagpieCodexLogin({ agent: 'codex', id, auth })
      if (
        !candidate ||
        accounts.some(
          (account) =>
            !account.apiAccount &&
            account.managedHomeRuntime !== 'wsl' &&
            account.providerAccountId === candidate.identity.providerAccountId
        )
      ) {
        continue
      }
      await registerCodexLogin(
        store,
        paths,
        importedAccount(
          id,
          {
            managedHomePath: home,
            managedHomeRuntime: 'host',
            wslDistro: null,
            wslLinuxHomePath: null
          },
          candidate
        )
      )
    } catch {
      console.warn('[codex-accounts] Could not finish a pending Magpie login import.')
    }
  }
}

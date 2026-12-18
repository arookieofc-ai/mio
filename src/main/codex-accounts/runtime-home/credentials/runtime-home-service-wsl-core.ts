import { readFileSync } from 'node:fs'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { join } from 'node:path'
import {
  codexAuthCouldBelongToManagedAccount,
  codexAuthMatchesManagedAccount,
  codexAuthMatchesSystemDefaultIdentity
} from '../../credentials/codex-auth-identity'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { managedWslCodexHomePath } from '../../managed-homes/codex-managed-home-path'
import type { CodexManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type { CodexReadBackMatch } from '../runtime-home-service-types'
import type { WslCodexAuthRead } from '../wsl/wsl-codex-auth-batch-reader'
import { CodexRuntimeHomeAuthProvenance } from './runtime-home-service-auth-provenance'

export abstract class CodexRuntimeHomeWslCore extends CodexRuntimeHomeAuthProvenance {
  protected getActiveAccount(
    accounts: CodexManagedAccount[],
    activeAccountId: string | null
  ): CodexManagedAccount | null {
    if (!activeAccountId) {
      return null
    }
    return accounts.find((account) => account.id === activeAccountId) ?? null
  }

  protected getWslManagedHomePath(account: CodexManagedAccount | null): string | null {
    return account ? managedWslCodexHomePath(account) : null
  }

  protected getWslManagedHomeIdentity(
    account: CodexManagedAccount | null
  ): { distro: string; linuxHomePath: string } | null {
    const path = this.getWslManagedHomePath(account)
    const home = path && parseWslUncPath(path)
    return home ? { distro: home.distro, linuxHomePath: home.linuxPath } : null
  }

  protected findManagedAccountForRuntimeAuth(
    runtimeAuthContents: string,
    expectedAccountId?: string,
    options?: {
      accounts: readonly CodexManagedAccount[]
      authReads: ReadonlyMap<string, WslCodexAuthRead>
    }
  ): CodexReadBackMatch {
    const matches: {
      account: CodexManagedAccount
      managedAuthPath: string
      managedAuthContents: string
    }[] = []
    let unreadableHomeCouldOwnRuntimeAuth = false
    for (const account of options?.accounts ?? this.store.getSettings().codexManagedAccounts) {
      if (account.apiAccount || (expectedAccountId && account.id !== expectedAccountId)) {
        continue
      }
      const managedAuthPath = join(account.managedHomePath, 'auth.json')
      let managedAuthContents: string
      const suppliedRead = options?.authReads.get(account.id)
      if (suppliedRead?.kind === 'missing') {
        continue
      }
      if (suppliedRead?.kind === 'unreadable') {
        // Keep scanning, but an unreadable possible owner makes any other match ambiguous.
        if (
          !expectedAccountId &&
          codexAuthCouldBelongToManagedAccount(runtimeAuthContents, account)
        ) {
          unreadableHomeCouldOwnRuntimeAuth = true
        }
        continue
      }
      if (suppliedRead?.kind === 'present') {
        managedAuthContents = suppliedRead.contents
      } else {
        try {
          managedAuthContents = readFileSync(managedAuthPath, 'utf-8')
        } catch (error) {
          if (
            !isDefinitiveAbsence(error) &&
            !expectedAccountId &&
            codexAuthCouldBelongToManagedAccount(runtimeAuthContents, account)
          ) {
            unreadableHomeCouldOwnRuntimeAuth = true
          }
          continue
        }
      }
      if (codexAuthMatchesManagedAccount(runtimeAuthContents, account, managedAuthContents)) {
        matches.push({ account, managedAuthPath, managedAuthContents })
      }
    }

    if (unreadableHomeCouldOwnRuntimeAuth) {
      return { kind: 'ambiguous' }
    }
    if (matches.length === 1) {
      return { kind: 'matched', ...matches[0] }
    }
    return { kind: matches.length === 0 ? 'none' : 'ambiguous' }
  }

  protected runtimeAuthMatchesSystemDefaultIdentity(
    runtimeAuthContents: string,
    systemDefaultAuthContents: string
  ): boolean {
    return codexAuthMatchesSystemDefaultIdentity(runtimeAuthContents, systemDefaultAuthContents)
  }
}

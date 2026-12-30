import { randomUUID } from 'node:crypto'
import { basename, join, posix } from 'node:path'
import { z } from 'zod'
import { claudeAccountIdentityKey } from '../../../shared/claude-account-identity'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { writePrivateProviderFile } from '../../credentials/private-provider-file'
import { writeActiveClaudeKeychainCredentials } from '../runtime-auth/keychain'
import type {
  ClaudeAccountRuntime,
  ClaudeAccountStore
} from '../selection/claude-account-selection'
import {
  getClaudeSignInTarget,
  type ClaudeAccountSelectionTarget
} from '../selection/runtime-selection'
import {
  claudeStateFileAsync,
  claudeStateLogin,
  invalidateClaudeFolderLoginCache
} from './claude-account-folder'
import { writeGuestSecretFile } from './claude-reauth-credentials'
import { readClaudeStateObject } from './claude-reauth-staging'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'

const loginSchema = lazyZodSchema(() =>
  z.object({
    auth: z.object({
      claudeAiOauth: z.object({
        accessToken: z.string().trim().min(1),
        refreshToken: z.string().trim().min(1),
        expiresAt: z.number().nonnegative(),
        refreshTokenExpiresAt: z.number().optional(),
        scopes: z.array(z.string()).optional(),
        subscriptionType: z.string().nullish(),
        rateLimitTier: z.string().nullish()
      })
    }),
    profile: z.object({
      emailAddress: z.string().trim().min(1).max(320),
      accountUuid: z.string().optional(),
      organizationUuid: z.string().nullish(),
      organizationName: z.string().nullish(),
      displayName: z.string().nullish(),
      organizationRole: z.string().nullish(),
      workspaceRole: z.string().nullish(),
      billingType: z.string().nullish(),
      hasExtraUsageEnabled: z.boolean().optional()
    })
  })
)

export type MagpieClaudeLogin = {
  auth: Record<string, unknown>
  profile: Record<string, unknown>
}

export function parseMagpieClaudeLogin(
  candidate: MagpieClaudeLogin,
  requested: ClaudeAccountSelectionTarget = { runtime: 'host' }
) {
  const target = getClaudeSignInTarget(requested)
  const parsed = loginSchema.safeParse(candidate)
  if (
    !parsed.success ||
    candidate.auth.apiKey ||
    candidate.auth.api_key ||
    candidate.auth.ANTHROPIC_API_KEY
  ) {
    throw new Error('Invalid Claude login.')
  }
  const { auth, profile } = parsed.data
  const login = claudeStateLogin({ oauthAccount: profile })
  if (!login) {
    throw new Error('Missing Claude identity.')
  }
  const identity = {
    ...login,
    managedAuthRuntime: target.runtime,
    wslDistro: target.wslDistro ?? null
  }
  const key = claudeAccountIdentityKey(identity)
  return { auth, profile, identity, key, target }
}

export async function importMagpieClaudeAccount(
  store: ClaudeAccountStore,
  runtime: ClaudeAccountRuntime,
  candidate: MagpieClaudeLogin,
  requested: ClaudeAccountSelectionTarget = { runtime: 'host' }
): Promise<'imported' | 'skipped'> {
  const { auth, profile, identity, key, target } = parseMagpieClaudeLogin(candidate, requested)
  const accounts = () => store.getSettings().claudeManagedAccounts
  if (accounts().some((account) => claudeAccountIdentityKey(account) === key)) {
    return 'skipped'
  }
  const id = randomUUID()
  try {
    const folder = await runtime.prepareAccountFolder(id, target)
    const statePath = await claudeStateFileAsync(folder.readPath)
    const current = await readClaudeStateObject(statePath).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return {}
      }
      throw error
    })
    if (!current) {
      throw new Error('Cannot read Claude account state.')
    }
    const state = JSON.stringify({
      ...current,
      oauthAccount: profile,
      hasCompletedOnboarding: true
    })
    const credentials = JSON.stringify(auth)
    if (target.runtime === 'wsl' && target.wslDistro) {
      await writeGuestSecretFile(
        target.wslDistro,
        posix.join(folder.configDir, '.credentials.json'),
        credentials
      )
      await writeGuestSecretFile(
        target.wslDistro,
        posix.join(folder.configDir, basename(statePath)),
        state
      )
    } else {
      await (process.platform === 'darwin'
        ? writeActiveClaudeKeychainCredentials(folder.configDir, credentials)
        : writePrivateProviderFile(join(folder.readPath, '.credentials.json'), credentials))
      await writePrivateProviderFile(statePath, state)
    }
    invalidateClaudeFolderLoginCache(statePath)
    const now = Date.now()
    store.updateSettings(
      {
        claudeManagedAccounts: [
          ...accounts(),
          {
            id,
            ...identity,
            managedAuthPath: folder.readPath,
            wslLinuxAuthPath: target.runtime === 'wsl' ? folder.configDir : null,
            authMethod: 'subscription-oauth',
            createdAt: now,
            updatedAt: now,
            lastAuthenticatedAt: now
          }
        ]
      },
      { notifyListeners: true }
    )
    return 'imported'
  } catch (error) {
    if (!accounts().some((account) => account.id === id)) {
      await runtime.removeAccountFolder(id, target)
    }
    throw error
  }
}

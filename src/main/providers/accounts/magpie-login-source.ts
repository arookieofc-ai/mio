import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { MagpieAccountImportItem } from '../../../shared/rpc-contract/accounts/magpie-account-import'
import type { MagpieAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import { isRecord } from '../../../shared/validation/is-record'
import {
  canRenewMagpieAccount,
  isMagpieSessionReference,
  type MagpieDataAccount
} from '../../managed-data-accounts/magpie-data-account'
import type { ManagedDataAccountSummary } from '../../../shared/agent-accounts/managed-account-types'
import type { ManagedDataAccountService } from '../../managed-data-accounts/service'
import { readMagpieJson, resolveMagpieConfigDir } from './magpie-config-source'
import { magpieCopilotLogin, magpieGrokLogin } from './magpie-native-logins'
import { consoleIdentity } from '../../managed-data-accounts/account-identity'
import { geminiCredentials } from '../../managed-data-accounts/gemini-profile'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function safeLabel(record: Record<string, unknown>, credential: unknown): string {
  const label = text(record.user)
  if (!label || /[\p{Cc}]/u.test(label)) {
    return ''
  }
  if (
    isRecord(credential) &&
    Object.entries(credential).some(
      ([name, value]) =>
        /key|token|access|refresh|secret|password/i.test(name) &&
        typeof value === 'string' &&
        value &&
        label.includes(value)
    )
  ) {
    return ''
  }
  return label.slice(0, 120)
}

export function describeMagpieLogin(
  record: Record<string, unknown>,
  credential: unknown = record.auth
): MagpieAccountImportItem {
  const agent = text(record.agent)
  return {
    id: randomUUID(),
    agent: /^(plugin:)?[a-z0-9][a-z0-9._-]{0,89}$/i.test(agent) ? agent : '',
    label: safeLabel(record, credential),
    status: 'ignored',
    needsSignIn: Boolean(record.lapsed || record.refused)
  }
}

function pluginCredential(
  record: Record<string, unknown>,
  provider: string,
  plugins: Record<string, unknown>
): (Record<string, unknown> & { type: 'api' | 'oauth' }) | null {
  const slot = text(record.home)
  // A slot belongs to exactly one provider. Never fall back to its first account.
  if (slot.split('#')[0] !== provider || !Object.hasOwn(plugins, slot)) {
    return null
  }
  const auth = plugins[slot]
  if (!isRecord(auth)) {
    return null
  }
  if (auth.type === 'api' && text(auth.key)) {
    return { ...auth, type: 'api' }
  }
  if (
    auth.type === 'oauth' &&
    text(auth.access) &&
    typeof auth.refresh === 'string' &&
    typeof auth.expires === 'number' &&
    Number.isFinite(auth.expires) &&
    auth.expires >= 0 &&
    !auth.key
  ) {
    return { ...auth, type: 'oauth' }
  }
  return null
}

async function dataAccount(
  record: Record<string, unknown>,
  item: MagpieAccountImportItem,
  plugins: Record<string, unknown>
): Promise<MagpieDataAccount | null> {
  const { agent, label, needsSignIn } = item
  if (!agent || !label || record.hidden) {
    return null
  }
  const sourceId = createHash('sha256')
    .update(JSON.stringify([agent, text(record.id) || text(record.home) || label]))
    .digest('hex')
  const base = { sourceId, label, needsSignIn }
  if (agent.startsWith('plugin:')) {
    const integration = agent.slice('plugin:'.length)
    const credential = pluginCredential(record, integration, plugins)
    if (!credential) {
      return null
    }
    if (
      integration === 'devin' &&
      credential.type === 'api' &&
      typeof credential.key === 'string'
    ) {
      if (credential.key.startsWith('devin-session-token$') || credential.key.startsWith('cog_')) {
        return {
          ...base,
          provider: 'devin',
          sessionToken: credential.key,
          apiKey: credential.key.startsWith('cog_') || undefined
        }
      }
    }
    if (credential.type === 'oauth') {
      if (integration === 'grok') {
        return magpieGrokLogin(
          base,
          text(credential.refresh),
          text(credential.accountId),
          text(credential.access)
        )
      }
      if (integration === 'github-copilot' || integration === 'copilot') {
        return magpieCopilotLogin(base)
      }
    }
    const session = isMagpieSessionReference(integration, credential)
    return { ...base, provider: 'opencode', integration, credential, session: session || undefined }
  }
  const auth = isRecord(record.auth) ? record.auth : {}
  if (auth.type === 'api' || auth.api_key || auth.apiKey || auth.OPENAI_API_KEY) {
    return null
  }
  if (agent === 'copilot') {
    return magpieCopilotLogin(base, text(auth.host))
  }
  if (agent === 'grok') {
    return magpieGrokLogin(base, text(record.home), label)
  }
  if (agent === 'gemini') {
    const credentials = geminiCredentials(auth)
    return { ...base, provider: 'gemini', credentials, needsSignIn: needsSignIn || !credentials }
  }
  if (agent === 'opencode') {
    return {
      ...base,
      provider: 'opencode',
      integration: 'opencode',
      console: true,
      needsSignIn: true,
      nativeIdentity: consoleIdentity(record.server, record.accountId, record.orgId)
    }
  }
  return null
}

export type MagpieLoginBatch = {
  native: Record<string, unknown>[]
  items: MagpieAccountImportItem[]
}

export function includeMagpieItem(
  item: MagpieAccountImportItem,
  source: string,
  review: MagpieAccountImportParams['review']
): boolean {
  if (!review) {
    return true
  }
  if ((item.kind === 'plugin-key' ? 'api' : 'login') !== review.category) {
    return false
  }
  item.id = createHash('sha256')
    .update(JSON.stringify([item.agent, item.kind, source, item.label]))
    .digest('hex')
  return review.selection.mode === 'preview' || review.selection.ids.includes(item.id)
}

export async function importMagpieDataAccounts(
  service: Pick<ManagedDataAccountService, 'importMagpieAccount' | 'listAfterMutations'>,
  configDir = resolveMagpieConfigDir(),
  review?: MagpieAccountImportParams['review']
): Promise<MagpieLoginBatch> {
  const logins = await readMagpieJson(join(configDir, 'logins.json'), [])
  if (!Array.isArray(logins)) {
    throw new Error('Invalid Magpie login file.')
  }
  if (review?.category !== 'api') {
    const consoleAccount = await readMagpieJson(
      join(configDir, 'opencode-account.json'),
      null
    ).catch(() => null)
    if (isRecord(consoleAccount) && text(consoleAccount.access)) {
      const user = safeLabel({ user: consoleAccount.email }, consoleAccount) || 'OpenCode Console'
      logins.push({
        agent: 'opencode',
        server: text(consoleAccount.server),
        accountId: text(consoleAccount.accountId),
        orgId: text(consoleAccount.orgId),
        id: JSON.stringify([
          text(consoleAccount.server),
          text(consoleAccount.accountId) || user,
          text(consoleAccount.orgId)
        ]),
        user
      })
    }
  }
  const hasPlugins = logins.some(
    (entry) => isRecord(entry) && text(entry.agent).startsWith('plugin:')
  )
  const plugins = hasPlugins
    ? await readMagpieJson(join(configDir, 'plugin-auth.json'), {}).catch(() => null)
    : {}
  const pluginSlots = isRecord(plugins) ? plugins : {}
  const native: MagpieLoginBatch['native'] = []
  const items: MagpieAccountImportItem[] = []
  const saved = new Map<string, ManagedDataAccountSummary[]>()
  const seen = new Set<string>()
  for (const entry of logins) {
    const record = isRecord(entry) ? entry : {}
    if (review && record.hidden) {
      continue
    }
    const auth = pluginSlots[text(record.home)] ?? record.auth
    const item = describeMagpieLogin(record, auth)
    if (!record.hidden && (item.agent === 'codex' || item.agent === 'claude')) {
      if (review?.category !== 'api') {
        native.push(record)
      }
      continue
    }
    const account = await dataAccount(record, item, pluginSlots)
    if (account) {
      item.destination = account.provider
      item.needsSignIn = account.needsSignIn
      item.kind =
        (account.provider === 'devin' && account.apiKey) ||
        ('credential' in account && !account.session && account.credential.type === 'api')
          ? 'plugin-key'
          : 'login'
      if (!includeMagpieItem(item, account.sourceId, review)) {
        continue
      }
      try {
        if (review?.selection.mode === 'preview') {
          let sources = saved.get(account.provider)
          if (!sources) {
            const state = await service.listAfterMutations(account.provider)
            sources = state.accounts
            saved.set(account.provider, sources)
          }
          const identity = 'nativeIdentity' in account ? account.nativeIdentity : undefined
          const existing = sources.find(
            (entry) =>
              entry.magpieSourceId === account.sourceId ||
              (identity && entry.nativeIdentity === identity)
          )
          item.status =
            seen.has(identity ?? account.sourceId) ||
            (existing && !canRenewMagpieAccount(existing, account))
              ? 'skipped'
              : 'available'
          seen.add(identity ?? account.sourceId)
        } else {
          item.status = await service.importMagpieAccount(
            account,
            review?.selection.mode === 'import'
          )
        }
      } catch {
        item.status = 'failed'
      }
    } else if (review?.selection.mode === 'import') {
      continue
    } else if (!record.hidden && item.agent.startsWith('plugin:')) {
      if (review) {
        if (!isRecord(auth) || (auth.type !== 'oauth' && auth.type !== 'api')) {
          continue
        }
        item.kind = auth.type === 'api' ? 'plugin-key' : 'login'
        if (!includeMagpieItem(item, text(record.home), review)) {
          continue
        }
      }
      item.status = 'failed'
    } else if (review) {
      continue
    }
    items.push(item)
  }
  return { native, items }
}

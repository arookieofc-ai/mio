import { createHash, randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { MagpieAccountImportItem } from '../../../shared/rpc-contract/accounts/magpie-account-import'
import type { MagpieAccountImportParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import { isRecord } from '../../../shared/validation/is-record'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'
import {
  canRenewMagpieAccount,
  isMagpieSessionReference,
  type MagpieDataAccount
} from '../../managed-data-accounts/magpie-data-account'
import type { ManagedDataAccountSummary } from '../../../shared/agent-accounts/managed-account-types'
import type { ManagedDataAccountService } from '../../managed-data-accounts/service'
import { resolveMagpieConfigDir } from './magpie-api-provider-import'
import { stripByteOrderMark } from '../../../shared/text/byte-order-mark'

const MAX_SOURCE_BYTES = 16 * 1024 * 1024

async function readSource(path: string, missing: unknown): Promise<unknown> {
  try {
    const before = await lstat(path)
    if (!before.isFile() || before.nlink !== 1 || before.size > MAX_SOURCE_BYTES) {
      throw new Error('Invalid Magpie account file.')
    }
    const { handle, stats } = await openLocalRegularFile(path)
    try {
      if (before.ino !== stats.ino || before.dev !== stats.dev) {
        throw new Error('Magpie accounts changed during import.')
      }
      const data = await readLocalFileBounded(handle, MAX_SOURCE_BYTES, stats.size)
      return JSON.parse(stripByteOrderMark(data.toString('utf8')))
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return missing
    }
    throw new Error('Could not read Magpie accounts.')
  }
}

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

function dataAccount(
  record: Record<string, unknown>,
  item: MagpieAccountImportItem,
  plugins: Record<string, unknown>
): MagpieDataAccount | null {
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
      typeof credential.key === 'string' &&
      credential.key.startsWith('devin-session-token$')
    ) {
      return { ...base, provider: 'devin', sessionToken: credential.key }
    }
    const session = isMagpieSessionReference(integration, credential)
    return { ...base, provider: 'opencode', integration, credential, session: session || undefined }
  }
  const auth = record.auth
  if (
    !isRecord(auth) ||
    auth.type === 'api' ||
    auth.api_key ||
    auth.apiKey ||
    auth.OPENAI_API_KEY
  ) {
    return null
  }
  const token = text(auth.oauth_token)
  if (agent === 'copilot' && token) {
    return {
      ...base,
      provider: 'opencode',
      integration: 'github-copilot',
      credential: { type: 'oauth', access: token, refresh: token, expires: 0 }
    }
  }
  if (
    agent === 'gemini' &&
    text(auth.access_token) &&
    text(auth.refresh_token) &&
    typeof auth.expiry_date === 'number' &&
    Number.isFinite(auth.expiry_date) &&
    auth.expiry_date >= 0
  ) {
    return {
      ...base,
      provider: 'opencode',
      integration: 'google',
      credential: {
        type: 'oauth',
        access: auth.access_token,
        refresh: auth.refresh_token,
        expires: auth.expiry_date
      }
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
  const logins = await readSource(join(configDir, 'logins.json'), [])
  if (!Array.isArray(logins)) {
    throw new Error('Invalid Magpie login file.')
  }
  const hasPlugins = logins.some(
    (entry) => isRecord(entry) && text(entry.agent).startsWith('plugin:')
  )
  const plugins = hasPlugins
    ? await readSource(join(configDir, 'plugin-auth.json'), {}).catch(() => null)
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
    const account = dataAccount(record, item, pluginSlots)
    if (account) {
      item.destination = account.provider
      item.kind =
        account.provider === 'opencode' && !account.session && account.credential.type === 'api'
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
          const existing = sources.find((entry) => entry.magpieSourceId === account.sourceId)
          item.status =
            seen.has(account.sourceId) || (existing && !canRenewMagpieAccount(existing, account))
              ? 'skipped'
              : 'available'
          seen.add(account.sourceId)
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

import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import {
  ApiServiceBinding,
  ApiServiceFields,
  ApiServiceKey,
  ApiServiceRef,
  type ApiServiceAction,
  type ApiServiceReply,
  type ApiServiceSummary
} from '../../../shared/rpc-contract/accounts/api-service'
import { ProviderApiKey } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { MagpieAccountImportItem } from '../../../shared/rpc-contract/accounts/magpie-account-import'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../../credentials/private-provider-file'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { readMagpieServices } from './magpie-api-provider-import'

const MAX_BYTES = 16 * 1024 * 1024

const version = lazyZodSchema(() =>
  ApiServiceFields.extend({
    bindings: z.array(ApiServiceBinding).max(5).optional(),
    keys: z
      .array(ApiServiceKey.extend({ apiKey: ProviderApiKey }))
      .min(1)
      .max(128)
  }).refine(({ keys, label, endpoints, models }) => {
    const visible = [label, ...Object.values(endpoints), ...models, ...keys.map((key) => key.label)]
    return (
      new Set(keys.map((key) => key.apiKey)).size === keys.length &&
      new Set(keys.map((key) => key.id)).size === keys.length &&
      !keys.some(
        (key) =>
          visible.some((value) => value.includes(key.apiKey)) ||
          (key.protocol && !endpoints[key.protocol])
      )
    )
  })
)

const library = lazyZodSchema(() =>
  z
    .array(
      ApiServiceRef.extend({
        current: version,
        previous: version.optional(),
        source: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional()
      })
    )
    .max(256)
)
type Library = z.infer<typeof library>
type Entry = Library[number]

function summaries(entries: Library): ApiServiceSummary[] {
  return entries.map(({ id, revision, current, previous }) => ({
    id,
    revision,
    label: current.label,
    endpoints: current.endpoints,
    models: current.models,
    keys: current.keys.map(({ id, label, protocol }) => ({ id, label, protocol })),
    canRestore: !!previous
  }))
}

function requireEntry(entries: Library, ref: Pick<Entry, 'id' | 'revision'>) {
  const entry = entries.find((item) => item.id === ref.id)
  if (!entry || entry.revision !== ref.revision) {
    throw new Error('The provider changed. Reload it before trying again.')
  }
  return entry
}

function save(entries: Library, request: Extract<ApiServiceAction, { action: 'save' }>): string {
  const existing = request.previous && requireEntry(entries, request.previous)
  const { label, endpoints, models } = request
  const keys = request.keys.map((key) => {
    if ('apiKey' in key) {
      return { ...key, id: randomUUID() }
    }
    const retained = existing?.current.keys.find((item) => item.id === key.id)
    if (
      !existing ||
      !retained ||
      (retained.protocol
        ? endpoints[retained.protocol] !== existing.current.endpoints[retained.protocol]
        : Object.values(endpoints).some(
            (url) => !Object.values(existing.current.endpoints).includes(url)
          ))
    ) {
      throw new Error('Enter new keys for the changed endpoint.')
    }
    return { ...retained, label: key.label }
  })
  const bindings = existing?.current.bindings?.filter(
    ({ keyId, protocol }) => endpoints[protocol] && keys.some((key) => key.id === keyId)
  )
  const current = { label, endpoints, models: [...new Set(models)], keys, bindings }
  const revision = randomUUID()
  if (existing) {
    existing.previous = existing.current
    existing.current = current
    existing.revision = revision
    return existing.id
  }
  const id = randomUUID()
  entries.push({ id, revision, current })
  return id
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function importServices(
  entries: Library,
  request: Extract<ApiServiceAction, { action: 'import' }>,
  configDir?: string
) {
  const result = await readMagpieServices({ configDir })
  const items: MagpieAccountImportItem[] = []
  const { selection } = request
  for (const service of result.services) {
    const { label, endpoints, models, apiKeys, keyDetails } = service
    const source = digest(service.sourceId)
    const id = digest(JSON.stringify([source, label, endpoints, models, apiKeys, keyDetails]))
    if (selection.mode === 'import' && !selection.ids.includes(id)) {
      continue
    }
    const parsed = version.safeParse({
      label,
      endpoints,
      models,
      keys: apiKeys.map((apiKey, index) => ({
        apiKey,
        label: keyDetails?.[index]?.label ?? `Key ${index + 1}`,
        protocol: keyDetails?.[index]?.protocol,
        id: randomUUID()
      }))
    })
    if (!parsed.success) {
      result.ignored++
      continue
    }
    const item: MagpieAccountImportItem = {
      id,
      agent: 'api',
      kind: 'plugin-key',
      label,
      status: 'available',
      needsSignIn: false
    }
    if (entries.some((entry) => entry.source === source)) {
      item.status = 'skipped'
    } else if (entries.length >= 256) {
      item.status = 'failed'
    } else if (selection.mode === 'import') {
      entries.push({ id: randomUUID(), revision: randomUUID(), current: parsed.data, source })
      item.status = 'imported'
    }
    items.push(item)
  }
  return { items, ignored: result.ignored }
}

async function readLibrary(file: string): Promise<Library> {
  try {
    return library.parse(JSON.parse(await readPrivateProviderFile(file, MAX_BYTES)))
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return []
    }
    throw new Error('Could not read saved API services.')
  }
}

export type ServiceUpdate = ApiServiceReply & { bindings?: z.infer<typeof ApiServiceBinding>[] }

export async function manageServices(
  directory: string,
  request: Extract<ApiServiceAction, { action: 'list' | 'remove' | 'save' | 'restore' | 'import' }>,
  configDir?: string,
  beforeRemove?: () => Promise<void>
): Promise<ServiceUpdate> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid API service directory.')
  }
  const file = join(directory, 'providers.json')
  return withFileTransactionLock(
    file,
    async () => {
      const entries = await readLibrary(file)
      if (request.action === 'list') {
        return { services: summaries(entries) }
      }
      let reply: ServiceUpdate = {}
      if (request.action === 'import') {
        reply = await importServices(entries, request, configDir)
        if (
          request.selection.mode === 'preview' ||
          !reply.items?.some((item) => item.status === 'imported')
        ) {
          return reply
        }
      } else if (request.action === 'save') {
        reply.serviceId = save(entries, request)
      } else {
        const entry = requireEntry(entries, request)
        if (request.action === 'remove') {
          await beforeRemove?.()
          entries.splice(entries.indexOf(entry), 1)
        } else {
          if (!entry.previous) {
            throw new Error('No earlier provider configuration.')
          }
          entry.current = entry.previous
          reply.bindings = entry.current.bindings
          delete entry.previous
          entry.revision = randomUUID()
          reply.serviceId = entry.id
        }
      }
      const checked = library.safeParse(entries)
      if (!checked.success) {
        throw new Error('Check the provider details and remove duplicate keys.')
      }
      await writePrivateProviderFile(file, JSON.stringify(checked.data), MAX_BYTES)
      return { ...reply, services: summaries(checked.data) }
    },
    { existingDirectory: true }
  )
}

export async function recordServiceBinding(
  directory: string,
  request: Extract<ApiServiceAction, { action: 'apply' }>,
  apply?: () => Promise<boolean>
): Promise<boolean> {
  const file = join(directory, 'providers.json')
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid API service directory.')
  }
  return withFileTransactionLock(
    file,
    async () => {
      const entries = await readLibrary(file)
      const { current } = requireEntry(entries, request)
      const { agent, keyId, protocol } = request
      if (apply && !(await apply())) {
        return false
      }
      const bindings = current.bindings ?? []
      if (
        bindings.some(
          (item) => item.agent === agent && item.keyId === keyId && item.protocol === protocol
        )
      ) {
        return true
      }
      current.bindings = [
        ...bindings.filter((item) => item.agent !== agent),
        { agent, keyId, protocol }
      ]
      await writePrivateProviderFile(file, JSON.stringify(entries), MAX_BYTES)
      return true
    },
    { existingDirectory: true }
  )
}

export async function serviceConnection(
  directory: string,
  request: Extract<ApiServiceAction, { protocol: string }>
) {
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid API service directory.')
  }
  const { current } = requireEntry(await readLibrary(join(directory, 'providers.json')), request)
  const baseUrl = current.endpoints[request.protocol]
  const key = current.keys.find((item) => item.id === request.keyId)
  if (!baseUrl || !key || (key.protocol && key.protocol !== request.protocol)) {
    throw new Error('Choose a configured endpoint and key.')
  }
  return {
    label: current.label,
    baseUrl,
    apiKey: key.apiKey,
    models: current.models,
    restricted: !!key.protocol
  }
}

import { createHash, randomUUID } from 'node:crypto'
import { lstat, readdir, rm, writeFile } from 'node:fs/promises'
import { join, parse, resolve } from 'node:path'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import {
  OpenCodeProviderSaveParams,
  ProviderApiKey,
  type OpenCodeProviderSave,
  type OpenCodeProviderSettings
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { claudeApiConfig, readClaudeApiConfig } from '../../claude-accounts/claude-api-config'
import {
  codexApiConfig,
  codexApiModelCatalog,
  readCodexApiConfig
} from '../../codex-accounts/codex-api-config'
import { MAX_AGENT_STATE_FILE_BYTES } from '../../codex/configuration/agent-state-file-reader'
import { getSystemCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import { rewriteRelativePathConfigValues } from '../../codex/configuration/settings/codex-config-path-reference-rewrite'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../../credentials/private-provider-file'
import {
  publishManagedAgentConfig,
  readRestoredAgentConfig
} from '../../mcp-servers/agent-configs/agent-config-file-write'
import { API_DIRECTORY, ensureApiDirectory, isNativeApiHome } from './native-api-home'

type Provider = 'claude' | 'codex'

const accountOperations = new Map<string, Promise<void>>()

function withApiHome<T>(home: string, run: () => Promise<T>): Promise<T> {
  const absolute = resolve(home)
  const key = process.platform === 'win32' ? absolute.toLowerCase() : absolute
  return runKeyedSerializedOperation(accountOperations, key, async () => {
    if (!(await lstat(home)).isDirectory()) {
      throw new Error('Invalid API account location.')
    }
    // Readers also recover interrupted publications, so they share the writers' lock.
    return withFileTransactionLock(join(home, API_DIRECTORY), run, { existingDirectory: true })
  })
}

async function readConfig(provider: Provider, home: string) {
  const path = join(home, provider === 'claude' ? 'settings.json' : 'config.toml')
  return readRestoredAgentConfig(path, async () => {
    const entry = await lstat(path).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return null
      }
      throw error
    })
    if (!entry) {
      return { path, contents: null }
    }
    if (!entry.isFile() || entry.nlink !== 1) {
      throw new Error('Invalid API account location.')
    }
    const { buffer, stats } = await readNodeFileWithinLimit(path, MAX_AGENT_STATE_FILE_BYTES, {
      regularFileOnly: true
    })
    if (stats.dev !== entry.dev || stats.ino !== entry.ino || stats.nlink !== 1) {
      throw new Error('The account settings changed. Try again.')
    }
    return { path, contents: buffer.toString('utf8') }
  })
}

async function inspectConfig(provider: Provider, home: string, contents: string) {
  const { managed, ...saved } =
    provider === 'claude' ? readClaudeApiConfig(contents) : await readCodexApiConfig(home, contents)
  const digest = createHash('sha256').update(JSON.stringify(managed)).digest('hex')
  return { ...saved, digest }
}

function ownershipFile(provider: Provider, home: string): string {
  return join(home, `${API_DIRECTORY}-${provider}.json`)
}

async function savedProvider(provider: Provider, home: string, contents: string | null) {
  try {
    if (!contents || !(await isNativeApiHome(home))) {
      throw new Error('Invalid API account files.')
    }
    const saved = await inspectConfig(provider, home, contents)
    try {
      const ownership = JSON.parse(await readPrivateProviderFile(ownershipFile(provider, home)))
      if (ownership[saved.revision] !== saved.digest) {
        throw new Error('The managed configuration was edited outside Mio.')
      }
    } catch (error) {
      // Older profiles acquire an ownership record on their first edit.
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    const keyPath = join(home, API_DIRECTORY, `${saved.revision}.key`)
    return { ...saved, keyPath }
  } catch {
    // Native parser errors can quote configuration values.
    throw new Error('Cannot read this API account. Check its settings and key file.')
  }
}

async function readSavedProvider(provider: Provider, home: string) {
  const { contents } = await readConfig(provider, home)
  return savedProvider(provider, home, contents)
}

export async function getApiProvider(
  provider: Provider,
  home: string
): Promise<OpenCodeProviderSettings> {
  return withApiHome(home, async () => (await readSavedProvider(provider, home)).settings)
}

function validateStoredKey(value: string): void {
  const result = ProviderApiKey.safeParse(value)
  if (!result.success || result.data !== value) {
    throw new Error('Invalid saved API key.')
  }
}

// Editing must remain possible when a missing or damaged key prevents launch.
export async function assertApiProviderReady(provider: Provider, home: string): Promise<void> {
  return withApiHome(home, async () => {
    const { keyPath } = await readSavedProvider(provider, home)
    try {
      validateStoredKey(await readPrivateProviderFile(keyPath))
    } catch {
      throw new Error('Edit this API account to replace its missing or invalid key.')
    }
  })
}

const revisionFile =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(key|json)$/

async function discardApiFiles(directory: string, files: string[]): Promise<void> {
  for (const name of files) {
    await rm(join(directory, name), { force: true }).catch(() => {
      console.warn('[accounts] Failed to remove a retired API account file.')
    })
  }
}

export async function writeApiProvider(
  provider: Provider,
  home: string,
  input: OpenCodeProviderSave
): Promise<void> {
  const parsed = OpenCodeProviderSaveParams.safeParse(input)
  if (!parsed.success) {
    throw new Error('Invalid API account settings.')
  }
  return withApiHome(home, () => saveProvider(provider, home, parsed.data))
}

async function referencedConfigText(home: string): Promise<string | null> {
  try {
    const claude = await readConfig('claude', home)
    const codex = await readConfig('codex', home)
    return [claude.contents, codex.contents].join('\n')
  } catch {
    return null
  }
}

async function readSystemCodexBaseConfig(): Promise<string | null> {
  const systemHome = getSystemCodexHomePath()
  try {
    const { buffer } = await readNodeFileWithinLimit(
      join(systemHome, 'config.toml'),
      MAX_AGENT_STATE_FILE_BYTES,
      { regularFileOnly: true }
    )
    const raw = buffer.toString('utf8').replace(/^\uFEFF/, '')
    return raw.trim() ? rewriteRelativePathConfigValues(raw, systemHome) : null
  } catch {
    return null
  }
}

async function saveProvider(
  provider: Provider,
  home: string,
  settings: OpenCodeProviderSave
): Promise<void> {
  const { path, contents } = await readConfig(provider, home)
  const previous = 'accountId' in settings ? await savedProvider(provider, home, contents) : null
  let key = settings.apiKey
  if (!key) {
    if (!previous || previous.settings.baseUrl !== settings.baseUrl) {
      throw new Error('Enter a new API key when changing the base URL.')
    }
    key = await readPrivateProviderFile(previous.keyPath)
    validateStoredKey(key)
  }
  const revision = randomUUID()
  let config: string
  if (provider === 'claude') {
    try {
      config = claudeApiConfig(contents, revision, settings)
    } catch {
      throw new Error('Invalid existing account configuration.')
    }
  } else if (contents !== null) {
    try {
      config = codexApiConfig(home, contents, revision, settings)
    } catch {
      throw new Error('Invalid existing account configuration.')
    }
  } else {
    const systemBase = await readSystemCodexBaseConfig()
    try {
      config = codexApiConfig(home, systemBase, revision, settings)
    } catch {
      config = codexApiConfig(home, null, revision, settings)
    }
  }
  const directory = await ensureApiDirectory(home)
  // Snapshot before staging so cleanup cannot race a writer that starts after our publication.
  const retired = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && revisionFile.test(entry.name))
    .map((entry) => entry.name)
  const keyFile = `${revision}.key`
  const catalogFile = `${revision}.json`
  const owned = provider === 'codex' ? [keyFile, catalogFile] : [keyFile]
  const staged = join(directory, `.${randomUUID()}.tmp`)
  let published = false
  // Publish the key and catalog together by switching one native config file last.
  try {
    await writePrivateProviderFile(join(directory, keyFile), key)
    if (provider === 'codex') {
      await writePrivateProviderFile(
        join(directory, catalogFile),
        codexApiModelCatalog(settings.models)
      )
    }
    const next = await inspectConfig(provider, home, config)
    // Either revision can be live if publication is interrupted.
    await writePrivateProviderFile(
      ownershipFile(provider, home),
      JSON.stringify({
        ...(previous && { [previous.revision]: previous.digest }),
        [revision]: next.digest
      })
    )
    await writeFile(staged, config, { flag: 'wx', mode: 0o600 })
    published = await publishManagedAgentConfig(path, staged, contents)
    if (!published) {
      throw new Error('The account settings changed. Try again.')
    }
  } catch (error) {
    if (!published) {
      // Another save may have kept this revision while changing other config fields.
      if ((await referencedConfigText(home))?.includes(revision) === false) {
        await discardApiFiles(directory, owned)
      }
    }
    throw error
  } finally {
    await rm(staged, { force: true }).catch(() => {})
  }
  const referenced = await referencedConfigText(home)
  if (referenced?.includes(revision)) {
    await discardApiFiles(
      directory,
      retired.filter((name) => !referenced.includes(parse(name).name))
    )
  }
}

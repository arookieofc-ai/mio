import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { readNodeFileSyncWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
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
import { observeAgentStateFile } from '../../codex/configuration/codex-path-observation'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../../credentials/private-provider-file'
import { writeFileAtomicallyIfUnchanged } from '../../filesystem/atomic-file-publication'
import { API_DIRECTORY, ensureApiDirectory, isNativeApiHome } from './native-api-home'

type Provider = 'claude' | 'codex'

function readConfig(provider: Provider, home: string) {
  const path = join(home, provider === 'claude' ? 'settings.json' : 'config.toml')
  const entry = lstatSync(path, { throwIfNoEntry: false })
  if (!lstatSync(home).isDirectory() || (entry && (!entry.isFile() || entry.nlink !== 1))) {
    throw new Error('Invalid API account location.')
  }
  const file = observeAgentStateFile(path)
  if (file.kind === 'indeterminate') {
    throw new Error('Cannot read the account configuration.')
  }
  return { path, contents: file.kind === 'present' ? file.value : null }
}

function savedProvider(provider: Provider, home: string, contents: string | null) {
  try {
    if (!contents || !isNativeApiHome(home)) {
      throw new Error('Invalid API account files.')
    }
    const saved =
      provider === 'claude' ? readClaudeApiConfig(contents) : readCodexApiConfig(home, contents)
    const keyPath = join(home, API_DIRECTORY, `${saved.revision}.key`)
    return { ...saved, keyPath }
  } catch {
    // Native parser errors can quote configuration values.
    throw new Error('Cannot read this API account. Check its settings and key file.')
  }
}

export function getApiProvider(provider: Provider, home: string): OpenCodeProviderSettings {
  return savedProvider(provider, home, readConfig(provider, home).contents).settings
}

function validateStoredKey(value: string): void {
  const result = ProviderApiKey.safeParse(value)
  if (!result.success || result.data !== value) {
    throw new Error('Invalid saved API key.')
  }
}

// Editing must remain possible when a missing or damaged key prevents launch.
export function assertApiProviderReady(provider: Provider, home: string): void {
  const { keyPath } = savedProvider(provider, home, readConfig(provider, home).contents)
  try {
    const file = lstatSync(keyPath)
    if (
      !file.isFile() ||
      file.nlink !== 1 ||
      (process.getuid && (file.uid !== process.getuid() || (file.mode & 0o077) !== 0))
    ) {
      throw new Error('Invalid private key file.')
    }
    const { buffer } = readNodeFileSyncWithinLimit(keyPath, 4096, { regularFileOnly: true })
    validateStoredKey(buffer.toString('utf8'))
  } catch {
    throw new Error('Edit this API account to replace its missing or invalid key.')
  }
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
  const settings = parsed.data
  const { path, contents } = readConfig(provider, home)
  const previous = 'accountId' in settings ? savedProvider(provider, home, contents) : null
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
  try {
    config =
      provider === 'claude'
        ? claudeApiConfig(contents, revision, settings)
        : codexApiConfig(home, contents, revision, settings)
  } catch {
    throw new Error('Invalid existing account configuration.')
  }
  const directory = await ensureApiDirectory(home)
  // Snapshot before staging so cleanup cannot race a writer that starts after our publication.
  const retired = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && revisionFile.test(entry.name))
    .map((entry) => entry.name)
  // Publish the key and catalog together by switching one native config file last.
  try {
    await writePrivateProviderFile(join(directory, `${revision}.key`), key)
    if (provider === 'codex') {
      await writePrivateProviderFile(
        join(directory, `${revision}.json`),
        codexApiModelCatalog(settings.models)
      )
    }
    if (!writeFileAtomicallyIfUnchanged(path, contents, config, { mode: 0o600 })) {
      throw new Error('The account settings changed. Try again.')
    }
  } catch (error) {
    // Guarded writes can fail during cleanup after the new config has already landed.
    const current = observeAgentStateFile(path)
    if (current.kind === 'indeterminate') {
      throw error
    }
    if (current.kind === 'absent' || current.value !== config) {
      await discardApiFiles(directory, [`${revision}.key`, `${revision}.json`])
      throw error
    }
  }
  await discardApiFiles(directory, retired)
}

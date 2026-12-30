import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { windowsSystem32Binary } from '@mio/process-host/windows-system-binary'
import { parse, stringify } from 'smol-toml'
import { OpenCodeProviderSettings } from '../../shared/rpc-contract/accounts/opencode-provider-params'
import { isRecord } from '../../shared/validation/is-record'
import { readPrivateProviderFile } from '../credentials/private-provider-file'
import { parseAgentStateJson } from '../codex/configuration/agent-state-file-reader'
import { API_DIRECTORY } from '../providers/accounts/native-api-home'

const PROVIDER = 'mio-api'

function credentialCommand(home: string, revision: string) {
  const key = `${revision}.key`
  const cwd = join(home, API_DIRECTORY)
  return process.platform === 'win32'
    ? { command: windowsSystem32Binary('cmd.exe'), args: ['/d', '/q', '/c', 'type', key], cwd }
    : { command: '/bin/cat', args: [key], cwd }
}

export async function readCodexApiConfig(home: string, contents: string) {
  const config = parse(contents)
  const path = config.model_catalog_json
  const revision = typeof path === 'string' && /([a-f0-9-]{36})\.json$/.exec(path)?.[1]
  const provider = isRecord(config.model_providers) && config.model_providers[PROVIDER]
  if (
    !revision ||
    path !== join(home, API_DIRECTORY, `${revision}.json`) ||
    config.model_provider !== PROVIDER ||
    !isRecord(provider) ||
    !isRecord(provider.auth) ||
    !isDeepStrictEqual({ ...provider.auth }, credentialCommand(home, revision))
  ) {
    throw new Error('Invalid Codex API account.')
  }
  const catalog = parseAgentStateJson(await readPrivateProviderFile(path))
  if (!isRecord(catalog) || !Array.isArray(catalog.models)) {
    throw new Error('Invalid Codex model catalog.')
  }
  return {
    revision,
    managed: [
      config.model,
      provider.base_url,
      provider.wire_api,
      provider.supports_websockets,
      provider.env_key,
      provider.experimental_bearer_token,
      provider.requires_openai_auth,
      catalog.models
    ],
    settings: OpenCodeProviderSettings.parse({
      baseUrl: provider.base_url,
      models: catalog.models.map((model: unknown) => isRecord(model) && model.slug)
    })
  }
}

export function codexApiConfig(
  home: string,
  current: string | null,
  revision: string,
  { baseUrl, models }: OpenCodeProviderSettings
): string {
  const config = parse(current ?? '')
  const providers = isRecord(config.model_providers) ? config.model_providers : {}
  const existingProvider = isRecord(providers[PROVIDER]) ? providers[PROVIDER] : {}
  const name =
    typeof existingProvider.name === 'string' && existingProvider.name.trim()
      ? existingProvider.name
      : 'Mio API'
  return stringify({
    ...config,
    model_provider: PROVIDER,
    model: models[0],
    model_catalog_json: join(home, API_DIRECTORY, `${revision}.json`),
    model_providers: {
      ...providers,
      [PROVIDER]: {
        ...existingProvider,
        name,
        base_url: baseUrl,
        wire_api: 'responses',
        supports_websockets: false,
        auth: credentialCommand(home, revision)
      }
    }
  })
}

// Codex requires a complete ModelInfo for each ID, even for a text-only Responses provider.
export function codexApiModelCatalog(models: string[]): string {
  return JSON.stringify({
    models: models.map((slug, priority) => ({
      slug,
      display_name: slug,
      description: slug,
      priority,
      visibility: 'list',
      supported_in_api: true,
      base_instructions: 'You are a coding assistant.',
      shell_type: 'shell_command',
      input_modalities: ['text'],
      supported_reasoning_levels: [],
      default_reasoning_level: null,
      supports_reasoning_summaries: false,
      support_verbosity: false,
      default_verbosity: null,
      apply_patch_tool_type: 'freeform',
      truncation_policy: { mode: 'tokens', limit: 10000 },
      supports_parallel_tool_calls: false,
      supports_search_tool: false,
      effective_context_window_percent: 95,
      service_tiers: [],
      experimental_supported_tools: []
    }))
  })
}

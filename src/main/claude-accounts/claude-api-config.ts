import { isRecord } from '../../shared/validation/is-record'
import { OpenCodeProviderSettings } from '../../shared/rpc-contract/accounts/opencode-provider-params'
import { API_DIRECTORY } from '../providers/accounts/native-api-home'

const TIERS = ['opus', 'sonnet', 'haiku', 'fable'] as const
type Tier = (typeof TIERS)[number]

const CLOUD_SWITCHES = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_USE_MANTLE'
]

const TIER_METADATA_SUFFIXES = ['_NAME', '_DESCRIPTION', '_SUPPORTED_CAPABILITIES']

function keyHelper(revision: string): string {
  return process.platform === 'win32'
    ? `type "%CLAUDE_CONFIG_DIR%\\${API_DIRECTORY}\\${revision}.key"`
    : `/bin/cat "$CLAUDE_CONFIG_DIR/${API_DIRECTORY}/${revision}.key"`
}

function parseSettings(contents: string | null): Record<string, unknown> {
  const settings: unknown = JSON.parse(contents ?? '{}')
  if (!isRecord(settings)) {
    throw new Error('Invalid Claude settings.')
  }
  return settings
}

function tierModelEnv(tier: Tier): string {
  return `ANTHROPIC_DEFAULT_${tier.toUpperCase()}_MODEL`
}

function readModelIds(settings: Record<string, unknown>, env: Record<string, unknown>): unknown {
  if (Array.isArray(settings.availableModels) && settings.availableModels.length) {
    return settings.availableModels
  }
  const ids = [
    settings.model,
    env.ANTHROPIC_MODEL,
    ...TIERS.map((tier) => env[tierModelEnv(tier)]),
    env.ANTHROPIC_SMALL_FAST_MODEL
  ]
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id.trim()))]
}

function tierModelsFor(models: string[]): Record<Tier, string | undefined> {
  const matched: Partial<Record<Tier, string>> = {}
  for (const model of models) {
    const tokens = new Set(model.toLowerCase().split(/[^a-z0-9]+/))
    for (const tier of TIERS) {
      if (tokens.has(tier) && !matched[tier]) {
        matched[tier] = model
      }
    }
  }
  const main = models[0]
  return {
    opus: matched.opus ?? main,
    sonnet: matched.sonnet ?? main,
    haiku: matched.haiku ?? main,
    fable: matched.fable
  }
}

function isManagedPickerOption(option: unknown, previousModels: ReadonlySet<string>): boolean {
  if (
    !isRecord(option) ||
    typeof option.model !== 'string' ||
    typeof option.label !== 'string' ||
    option.label !== option.model ||
    Object.keys(option).some((key) => key !== 'model' && key !== 'label')
  ) {
    return false
  }
  return previousModels.has(option.model)
}

function mergeModelPicker(
  current: unknown,
  models: string[],
  previousModels: ReadonlySet<string>
): Record<string, unknown> {
  const picker = isRecord(current) ? current : {}
  const existingOptions = Array.isArray(picker.options) ? picker.options : []
  const options: unknown[] = []
  const seen = new Set<string>()
  for (const option of existingOptions) {
    if (isManagedPickerOption(option, previousModels)) {
      continue
    }
    options.push(option)
    if (isRecord(option) && typeof option.model === 'string') {
      seen.add(option.model.trim())
    }
  }
  for (const model of models) {
    const id = model.trim()
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    options.push({ model, label: model })
  }
  return {
    ...picker,
    replaceBuiltInOptions: Object.hasOwn(picker, 'replaceBuiltInOptions')
      ? picker.replaceBuiltInOptions
      : true,
    options
  }
}

function nextEnv(
  current: Record<string, unknown>,
  baseUrl: string,
  tierModels: Record<Tier, string | undefined>
): Record<string, unknown> {
  const env = { ...current }
  for (const tier of TIERS) {
    const modelEnv = tierModelEnv(tier)
    const previous = typeof env[modelEnv] === 'string' ? env[modelEnv] : undefined
    const next = tierModels[tier]
    if (next === undefined) {
      delete env[modelEnv]
    } else {
      env[modelEnv] = next
    }
    if (previous !== next) {
      for (const suffix of TIER_METADATA_SUFFIXES) {
        delete env[`${modelEnv}${suffix}`]
      }
    }
  }
  env.ANTHROPIC_BASE_URL = baseUrl
  env.ANTHROPIC_API_KEY = ''
  env.ANTHROPIC_AUTH_TOKEN = ''
  env.ANTHROPIC_CUSTOM_HEADERS = ''
  env.CLAUDE_CODE_OAUTH_TOKEN = ''
  for (const name of CLOUD_SWITCHES) {
    env[name] = '0'
  }
  delete env.ANTHROPIC_MODEL
  env.ANTHROPIC_SMALL_FAST_MODEL = tierModels.haiku
  return env
}

export function readClaudeApiConfig(contents: string) {
  const settings = parseSettings(contents)
  const { env, apiKeyHelper } = settings
  const revision =
    typeof apiKeyHelper === 'string' && /([a-f0-9-]{36})\.key"/.exec(apiKeyHelper)?.[1]
  if (!revision || apiKeyHelper !== keyHelper(revision) || !isRecord(env)) {
    throw new Error('Invalid Claude API account.')
  }
  const parsed = OpenCodeProviderSettings.parse({
    baseUrl: env.ANTHROPIC_BASE_URL,
    models: readModelIds(settings, env)
  })
  const managed = new Set(parsed.models)
  const picker = isRecord(settings.modelPicker) ? settings.modelPicker : {}
  const options = Array.isArray(picker.options) ? picker.options : []
  return {
    revision,
    settings: parsed,
    managed: [
      parsed,
      settings.model,
      picker.replaceBuiltInOptions,
      options
        .filter((option) => isManagedPickerOption(option, managed))
        .map((option) => option.model),
      env.ANTHROPIC_MODEL,
      env.ANTHROPIC_SMALL_FAST_MODEL,
      env.ANTHROPIC_API_KEY,
      env.ANTHROPIC_AUTH_TOKEN,
      env.CLAUDE_CODE_OAUTH_TOKEN,
      env.ANTHROPIC_CUSTOM_HEADERS,
      ...TIERS.map((tier) => env[tierModelEnv(tier)]),
      ...CLOUD_SWITCHES.map((name) => env[name])
    ]
  }
}

export function claudeApiConfig(
  current: string | null,
  revision: string,
  { baseUrl, models }: OpenCodeProviderSettings
): string {
  const settings = parseSettings(current)
  const env = isRecord(settings.env) ? settings.env : {}
  const previousModels = readModelIds(settings, env)
  const previousModelSet = new Set(
    Array.isArray(previousModels)
      ? previousModels.filter((model): model is string => typeof model === 'string')
      : []
  )
  const model = models[0]
  return `${JSON.stringify(
    {
      ...settings,
      apiKeyHelper: keyHelper(revision),
      env: nextEnv(env, baseUrl, tierModelsFor(models)),
      model,
      availableModels: models,
      modelPicker: mergeModelPicker(settings.modelPicker, models, previousModelSet)
    },
    null,
    2
  )}\n`
}

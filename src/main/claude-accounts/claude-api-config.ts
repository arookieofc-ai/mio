import { isRecord } from '../../shared/validation/is-record'
import { OpenCodeProviderSettings } from '../../shared/rpc-contract/accounts/opencode-provider-params'
import { API_DIRECTORY } from '../providers/accounts/native-api-home'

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

export function readClaudeApiConfig(contents: string) {
  const { env, apiKeyHelper, availableModels } = parseSettings(contents)
  const revision =
    typeof apiKeyHelper === 'string' && /([a-f0-9-]{36})\.key"/.exec(apiKeyHelper)?.[1]
  if (!revision || apiKeyHelper !== keyHelper(revision) || !isRecord(env)) {
    throw new Error('Invalid Claude API account.')
  }
  return {
    revision,
    settings: OpenCodeProviderSettings.parse({
      baseUrl: env.ANTHROPIC_BASE_URL,
      models: availableModels
    })
  }
}

export function claudeApiConfig(
  current: string | null,
  revision: string,
  { baseUrl, models }: OpenCodeProviderSettings
): string {
  const settings = parseSettings(current)
  const env = isRecord(settings.env) ? settings.env : {}
  const sharedEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE_CODE_USE_)/i.test(name))
  )
  const model = models[0]
  return `${JSON.stringify(
    {
      ...settings,
      apiKeyHelper: keyHelper(revision),
      env: {
        ...sharedEnv,
        ANTHROPIC_BASE_URL: baseUrl,
        ANTHROPIC_API_KEY: '',
        ANTHROPIC_AUTH_TOKEN: '',
        ANTHROPIC_CUSTOM_HEADERS: '',
        CLAUDE_CODE_OAUTH_TOKEN: '',
        CLAUDE_CODE_USE_BEDROCK: '0',
        CLAUDE_CODE_USE_VERTEX: '0',
        CLAUDE_CODE_USE_FOUNDRY: '0',
        ANTHROPIC_MODEL: model,
        ANTHROPIC_DEFAULT_OPUS_MODEL: model,
        ANTHROPIC_DEFAULT_SONNET_MODEL: model,
        ANTHROPIC_DEFAULT_HAIKU_MODEL: model
      },
      model,
      availableModels: models,
      modelPicker: {
        replaceBuiltInOptions: true,
        options: models.map((id) => ({ model: id, label: id }))
      }
    },
    null,
    2
  )}\n`
}

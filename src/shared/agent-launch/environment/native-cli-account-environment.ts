import {
  nativeCliHome,
  type NativeCliAccountProvider
} from '../../agent-accounts/managed-account-types'

export const nativeCliOverrides = {
  devin: [
    'WINDSURF_API_KEY',
    'WINDSURF_API_SERVER_URL',
    'WINDSURF_HOST_API_SERVER_URL',
    'DEVIN_SESSIONS_DIR'
  ],
  copilot: [
    'COPILOT_GITHUB_TOKEN',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_HOST',
    'COPILOT_GH_HOST',
    'COPILOT_PROVIDERS_CONFIG',
    'COPILOT_PROVIDER_TYPE',
    'COPILOT_PROVIDER_BASE_URL',
    'COPILOT_PROVIDER_HEADERS',
    'COPILOT_PROVIDER_API_KEY',
    'COPILOT_PROVIDER_API_KEY_COMMAND',
    'COPILOT_PROVIDER_MODEL'
  ],
  gemini: [
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_CLOUD_ACCESS_TOKEN',
    'GOOGLE_GENAI_USE_VERTEXAI',
    'GOOGLE_GENAI_USE_GCA',
    'GOOGLE_GEMINI_BASE_URL'
  ],
  grok: [
    'XAI_API_KEY',
    'GROK_API_KEY',
    'GROK_OIDC_ISSUER',
    'GROK_OIDC_CLIENT_ID',
    'GROK_AUTH_PATH',
    'GROK_AUTH_PROVIDER_COMMAND',
    'GROK_AUTH_EXPIRED',
    'GROK_AUTH_TOKEN',
    'XAI_AUTH_TOKEN',
    'XAI_BASE_URL',
    'GROK_BASE_URL'
  ]
}

export function bindNativeCliHome(
  env: Record<string, string | undefined>,
  provider: NativeCliAccountProvider | 'gemini',
  home: string,
  inheritParent = false
): void {
  const variable = nativeCliHome[provider]
  const original =
    env[variable] ?? Object.entries(env).find(([name]) => name.toUpperCase() === variable)?.[1]
  for (const name of Object.keys(env)) {
    const key = name.toUpperCase()
    if (key === variable || nativeCliOverrides[provider].includes(key)) {
      delete env[name]
    }
  }
  // PTYs merge this overlay with their parent environment after account selection.
  if (inheritParent) {
    for (const key of nativeCliOverrides[provider]) {
      env[key] = ''
    }
    env.MIO_DATA_ACCOUNT_PROVIDER = provider
    env.MIO_DATA_ACCOUNT_DATA_HOME = home
    env.MIO_DATA_ACCOUNT_ORIGINAL_ENV = JSON.stringify({ [variable]: original ?? null })
  }
  env[variable] = home
}

export function restoreNativeCliHome(
  env: Record<string, string | undefined>,
  provider: NativeCliAccountProvider | 'gemini',
  restoreOriginal: boolean
): void {
  const variable = nativeCliHome[provider]
  if (env.MIO_DATA_ACCOUNT_DATA_HOME && env[variable] === env.MIO_DATA_ACCOUNT_DATA_HOME) {
    delete env[variable]
    try {
      const value: unknown = JSON.parse(env.MIO_DATA_ACCOUNT_ORIGINAL_ENV ?? 'null')?.[variable]
      if (restoreOriginal && typeof value === 'string') {
        env[variable] = value
      }
    } catch {
      // A stale marker can only clear its own overlay.
    }
    for (const key of nativeCliOverrides[provider]) {
      if (env[key] === '') {
        delete env[key]
      }
    }
  }
  delete env.MIO_DATA_ACCOUNT_PROVIDER
  delete env.MIO_DATA_ACCOUNT_DATA_HOME
  delete env.MIO_DATA_ACCOUNT_ORIGINAL_ENV
}

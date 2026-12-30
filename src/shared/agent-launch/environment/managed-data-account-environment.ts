import { isNativeCliAccountProvider } from '../../agent-accounts/managed-account-types'
import { restoreNativeCliHome } from './native-cli-account-environment'
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const originalEnvironment = lazyZodSchema(() =>
  z.object({
    XDG_DATA_HOME: z.string().nullable(),
    XDG_STATE_HOME: z.string().nullable(),
    OPENCODE_AUTH_CONTENT: z.string().nullable(),
    OPENCODE_DB: z.string().nullable(),
    OPENCODE_CONFIG: z.string().nullable().optional(),
    inlineAuthReference: z.uuid().optional()
  })
)
const ORIGINAL_ENV = 'MIO_DATA_ACCOUNT_ORIGINAL_ENV'
export const MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS = [
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'OPENCODE_AUTH_CONTENT',
  'OPENCODE_DB',
  'OPENCODE_CONFIG'
] as const

export function captureManagedDataAccountOriginalEnvironment(
  environment: Record<string, string>,
  inlineAuthReference?: string
): void {
  environment[ORIGINAL_ENV] = JSON.stringify({
    ...Object.fromEntries(
      MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS.map((key) => [key, environment[key] ?? null])
    ),
    OPENCODE_AUTH_CONTENT: environment.OPENCODE_AUTH_CONTENT === '' ? '' : null,
    ...(inlineAuthReference ? { inlineAuthReference } : {})
  })
}

export function restoreManagedDataAccountEnvironment(
  environment: Record<string, string | undefined>,
  restoreOriginal = true,
  resolveInlineAuth?: (reference: string) => string | undefined
): void {
  const provider = environment.MIO_DATA_ACCOUNT_PROVIDER
  if (provider && (provider === 'gemini' || isNativeCliAccountProvider(provider))) {
    restoreNativeCliHome(environment, provider, restoreOriginal)
    return
  }
  const dataHome = environment.MIO_DATA_ACCOUNT_DATA_HOME
  const devinSessions = environment.MIO_DATA_ACCOUNT_DEVIN_SESSIONS
  if (provider === 'devin' && devinSessions) {
    delete environment.WINDSURF_API_KEY
    if (environment.DEVIN_SESSIONS_DIR === devinSessions) {
      delete environment.DEVIN_SESSIONS_DIR
    }
    for (const name of ['WINDSURF_API_SERVER_URL', 'WINDSURF_HOST_API_SERVER_URL']) {
      if (environment[name] === 'https://server.codeium.com') {
        delete environment[name]
      }
    }
  }
  delete environment.MIO_DATA_ACCOUNT_DEVIN_SESSIONS
  const configMarker = environment.MIO_DATA_ACCOUNT_CONFIG
  delete environment.MIO_DATA_ACCOUNT_CONFIG
  if (!dataHome) {
    // A System-store resume marks only the provider.
    if (provider === 'opencode') {
      delete environment.MIO_DATA_ACCOUNT_PROVIDER
    }
    return
  }
  if (provider !== undefined && provider !== 'opencode' && provider !== 'devin') {
    return
  }
  let original: z.infer<typeof originalEnvironment> | undefined
  try {
    const parsed = originalEnvironment.safeParse(JSON.parse(environment[ORIGINAL_ENV] ?? 'null'))
    if (restoreOriginal && parsed.success) {
      original = parsed.data
    }
  } catch {
    // Older panes have no baseline snapshot; strip only their owned overrides.
  }
  const ownsOpenCode =
    provider === 'opencode' &&
    environment.XDG_DATA_HOME === dataHome &&
    environment.MIO_DATA_ACCOUNT_STATE_HOME !== undefined &&
    environment.XDG_STATE_HOME === environment.MIO_DATA_ACCOUNT_STATE_HOME
  const inlineAuth =
    ownsOpenCode && environment.OPENCODE_AUTH_CONTENT === '' && original?.inlineAuthReference
      ? resolveInlineAuth?.(original.inlineAuthReference)
      : original?.OPENCODE_AUTH_CONTENT
  function restore(
    key: (typeof MANAGED_DATA_ACCOUNT_BASELINE_ENV_KEYS)[number],
    ownedValue: string | undefined
  ): void {
    if (ownedValue === undefined || environment[key] !== ownedValue) {
      return
    }
    const value = key === 'OPENCODE_AUTH_CONTENT' ? inlineAuth : original?.[key]
    if (typeof value === 'string') {
      environment[key] = value
    } else {
      delete environment[key]
    }
  }
  restore('XDG_DATA_HOME', dataHome)
  restore('XDG_STATE_HOME', environment.MIO_DATA_ACCOUNT_STATE_HOME)
  if (provider === 'opencode') {
    restore('OPENCODE_CONFIG', configMarker)
  }
  if (ownsOpenCode) {
    restore('OPENCODE_AUTH_CONTENT', '')
    restore('OPENCODE_DB', 'opencode.db')
  }
  delete environment.MIO_DATA_ACCOUNT_DATA_HOME
  delete environment.MIO_DATA_ACCOUNT_STATE_HOME
  delete environment.MIO_DATA_ACCOUNT_PROVIDER
  delete environment[ORIGINAL_ENV]
}

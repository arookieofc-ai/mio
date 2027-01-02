import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { isConfirmedFileNotFoundError } from '../../../shared/file-write/file-write-disk-precondition'
import { claudeManagedSettingsFile } from '../../claude/configuration/claude-managed-settings-file'
import { defaultClaudeConfigDir } from '../../claude/structured/launch/claude-config-dir-pin'
import { mergeCommandEnvironment } from '../../../shared/shell/launch/command-environment'
import { lazyZodObject } from '../../../shared/schema/lazy-zod-schema'

export const CLAUDE_TRANSLATION_ROUTING_KEYS = [
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy'
] as const

const profileKeys = new Set<string>([
  ...CLAUDE_TRANSLATION_ROUTING_KEYS.filter((key) => key !== 'CLAUDE_CONFIG_DIR'),
  'NODE_EXTRA_CA_CERTS'
])

const claudeSettings = lazyZodObject(() => ({
  env: z.record(z.string(), z.unknown()).optional(),
  modelOverrides: z.record(z.string(), z.unknown()).optional(),
  hooks: z.record(z.string(), z.unknown()).optional(),
  enabledPlugins: z.record(z.string(), z.unknown()).optional(),
  managedMcpServers: z.unknown().optional(),
  policyHelper: z.unknown().optional(),
  fallbackModel: z.unknown().optional(),
  switchModelsOnFlag: z.unknown().optional()
}))

async function readTranslationProfile(file: string) {
  try {
    return claudeSettings.parse(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if (isConfirmedFileNotFoundError(error)) {
      return {}
    }
    throw error
  }
}

async function hasManagedSettingsDropIns(dir: string): Promise<boolean> {
  try {
    const names = await readdir(dir)
    return names.some((name) => !name.startsWith('.') && name.endsWith('.json'))
  } catch (error) {
    if (isConfirmedFileNotFoundError(error)) {
      return false
    }
    throw error
  }
}

function allowlistedProfileEnv(
  fields: Record<string, unknown> | undefined
): Record<string, string> {
  const entries: [string, string][] = []
  for (const [key, value] of Object.entries(fields ?? {})) {
    const name = process.platform === 'win32' ? key.toUpperCase() : key
    if (profileKeys.has(name) && typeof value === 'string') {
      entries.push([name, value])
    }
  }
  return Object.fromEntries(entries)
}

export async function prepareClaudeTranslationEnv(base: NodeJS.ProcessEnv | undefined) {
  const env = mergeCommandEnvironment(base, {}, process.platform)
  const managedFile = claudeManagedSettingsFile(env)
  const [profile, managed, hasDropIns] = await Promise.all([
    readTranslationProfile(join(defaultClaudeConfigDir(env), 'settings.json')),
    readTranslationProfile(managedFile),
    hasManagedSettingsDropIns(join(dirname(managedFile), 'managed-settings.d'))
  ])
  // Claude can apply organization hooks and plugins even when user settings are disabled.
  if (
    hasDropIns ||
    Object.keys(managed.hooks ?? {}).length > 0 ||
    Object.values(managed.enabledPlugins ?? {}).some(Boolean) ||
    managed.managedMcpServers !== undefined ||
    managed.policyHelper !== undefined ||
    Object.keys(profile.modelOverrides ?? {}).length > 0 ||
    Object.keys(managed.modelOverrides ?? {}).length > 0 ||
    managed.switchModelsOnFlag === true ||
    (managed.fallbackModel !== undefined &&
      (!Array.isArray(managed.fallbackModel) || managed.fallbackModel.length > 0))
  ) {
    return { kind: 'unsupported' } as const
  }
  // The CLI skips settings sources, including their hooks and auth commands. Carry only auth and routing env.
  const prepared = mergeCommandEnvironment(
    env,
    {
      ...allowlistedProfileEnv(profile.env),
      ...allowlistedProfileEnv(managed.env),
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_TOOL_SEARCH: 'false'
    },
    process.platform
  )
  return { kind: 'ready', env: prepared ?? {} } as const
}

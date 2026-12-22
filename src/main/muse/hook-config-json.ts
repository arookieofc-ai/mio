import { readFile } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { isPlainObject } from '../agent-hooks/installation/configuration/hooks-json-read'
import { stripByteOrderMark } from '../../shared/text/byte-order-mark'
import {
  readCrashNulFilledHookConfigBackupAsync,
  toHookConfigSource
} from '../agent-hooks/installation/configuration/crash-nul-filled-hook-config-backup'

// Muse strips nonstandard environment variables from managed hooks unless allowlisted.
export const MUSE_MANAGED_HOOK_ENV_VARS = [
  'MIO_AGENT_HOOK_PORT',
  'MIO_AGENT_HOOK_TOKEN',
  'MIO_AGENT_HOOK_ENV',
  'MIO_AGENT_HOOK_VERSION',
  'MIO_AGENT_HOOK_TRANSPORT',
  'MIO_AGENT_HOOK_ENDPOINT',
  'MIO_PANE_KEY',
  'MIO_TAB_ID',
  'MIO_WORKTREE_ID',
  'MIO_AGENT_LAUNCH_TOKEN',
  // Windows cmd AutoRun may need USERPROFILE or every hook exits 1.
  'USERPROFILE'
] as const

export function hasMioEnvVars(config: Record<string, unknown>): boolean {
  const names: readonly unknown[] = MUSE_MANAGED_HOOK_ENV_VARS
  const listed = config.managed_hooks_env_vars
  return Array.isArray(listed) && listed.some((name) => names.includes(name))
}

export type MuseSettingsSource = {
  text: string | null
  config: Record<string, unknown>
}

export function parseMuseSettingsText(
  text: string,
  diagnosticName: string,
  errors: ParseError[] = []
): Record<string, unknown> | null {
  const parsed = parseJsonc(stripByteOrderMark(text), errors)
  if (errors.length > 0) {
    console.warn(
      `Could not parse ${diagnosticName}: ${errors.map((e) => `offset ${e.offset} length ${e.length}`).join(', ')}`
    )
    return null
  }
  if (parsed === undefined) {
    return {}
  }
  return isPlainObject(parsed) ? parsed : null
}

export async function readMuseSettingsSource(
  configPath: string,
  errors?: ParseError[]
): Promise<MuseSettingsSource | null> {
  let text: string
  try {
    text = await readFile(configPath, 'utf-8')
  } catch (error) {
    return isDefinitiveAbsence(error) ? { text: null, config: {} } : null
  }
  return (
    (await readCrashNulFilledHookConfigBackupAsync(configPath, text, (backupText) =>
      parseMuseSettingsText(backupText, 'Muse settings.json.bak')
    )) ?? toHookConfigSource(text, parseMuseSettingsText(text, 'Muse settings.json', errors))
  )
}

export function serializeMuseSettings(
  originalText: string | null,
  managedHooksPath: string | undefined
): string {
  if (originalText === null) {
    // Muse rejects new settings without schema_version: 1.
    const config: Record<string, unknown> = { schema_version: 1 }
    if (managedHooksPath !== undefined) {
      config.managed_hooks_path = managedHooksPath
      config.managed_hooks_env_vars = MUSE_MANAGED_HOOK_ENV_VARS
    }
    return `${JSON.stringify(config, null, 2)}\n`
  }
  let text = originalText
  const parsed = parseMuseSettingsText(originalText, 'Muse settings.json')
  if (parsed?.schema_version === undefined) {
    text = applyEdits(
      text,
      modify(text, ['schema_version'], 1, { formattingOptions: { insertSpaces: true, tabSize: 2 } })
    )
  }
  const current = parseMuseSettingsText(text, 'Muse settings.json')
  if (current?.managed_hooks_path !== managedHooksPath) {
    text = applyEdits(
      text,
      modify(text, ['managed_hooks_path'], managedHooksPath, {
        formattingOptions: { insertSpaces: true, tabSize: 2 }
      })
    )
  }
  const existing = current?.managed_hooks_env_vars
  const listed = Array.isArray(existing) ? existing : []
  const mioNames: readonly string[] = MUSE_MANAGED_HOOK_ENV_VARS
  // Removal keeps only names the user added; an emptied list goes with Mio's pointer.
  const nextNames =
    managedHooksPath !== undefined
      ? [
          ...new Set([
            ...listed.filter((value): value is string => typeof value === 'string'),
            ...MUSE_MANAGED_HOOK_ENV_VARS
          ])
        ]
      : listed.filter((value) => typeof value !== 'string' || !mioNames.includes(value))
  const nextValue = managedHooksPath === undefined && nextNames.length === 0 ? undefined : nextNames
  if (
    (managedHooksPath !== undefined || Array.isArray(existing)) &&
    JSON.stringify(existing) !== JSON.stringify(nextValue)
  ) {
    text = applyEdits(
      text,
      modify(text, ['managed_hooks_env_vars'], nextValue, {
        formattingOptions: { insertSpaces: true, tabSize: 2 }
      })
    )
  }
  return text
}

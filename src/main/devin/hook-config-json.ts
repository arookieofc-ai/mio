import { readFile } from 'node:fs/promises'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { isPlainObject } from '../agent-hooks/installation/configuration/hooks-json-read'
import {
  readCrashNulFilledHookConfigBackupAsync,
  toHookConfigSource
} from '../agent-hooks/installation/configuration/crash-nul-filled-hook-config-backup'
import type { HooksConfig } from '../agent-hooks/installation/configuration/hook-config-schema'
import { stripByteOrderMark } from '../../shared/text/byte-order-mark'

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
}

/** Devin documents config.json as JSONC; stock JSON.parse rejects comments. */
export async function readDevinHooksConfig(
  configPath: string,
  errors?: ParseError[]
): Promise<HooksConfig | null> {
  return (await readDevinHooksSource(configPath, errors))?.config ?? null
}

export async function readDevinHooksSource(
  configPath: string,
  errors?: ParseError[]
): Promise<{ text: string | null; config: HooksConfig } | null> {
  let text: string
  try {
    text = await readFile(configPath, 'utf-8')
  } catch (error) {
    return isMissingFileError(error) ? { text: null, config: {} } : null
  }
  return (
    (await readCrashNulFilledHookConfigBackupAsync(configPath, text, (backupText) =>
      parseDevinHooksConfigText(backupText, 'Devin config.json.bak')
    )) ?? toHookConfigSource(text, parseDevinHooksConfigText(text, 'Devin config.json', errors))
  )
}

/** Edit JSONC in place to preserve user comments, key order, and formatting. */
export function serializeDevinHooksConfig(
  originalText: string | null,
  nextConfig: HooksConfig
): string {
  if (originalText === null) {
    return `${JSON.stringify(nextConfig, null, 2)}\n`
  }

  const previous = parseJsonc(originalText) as HooksConfig | undefined
  const previousHooks = isPlainObject(previous?.hooks) ? (previous.hooks ?? {}) : {}
  const nextHooks = nextConfig.hooks ?? {}

  let text = originalText
  // Leave unchanged events intact so their attached comments survive.
  for (const eventName of new Set([...Object.keys(previousHooks), ...Object.keys(nextHooks)])) {
    const nextValue = nextHooks[eventName]
    if (JSON.stringify(previousHooks[eventName]) === JSON.stringify(nextValue)) {
      continue
    }
    text = applyEdits(
      text,
      // jsonc-parser removes a key when its replacement is undefined.
      modify(text, ['hooks', eventName], nextValue, {
        formattingOptions: { insertSpaces: true, tabSize: 2 }
      })
    )
  }
  return text
}

export function parseDevinHooksConfigText(
  text: string,
  diagnosticName: string,
  errors: ParseError[] = []
): HooksConfig | null {
  // Devin loads a config.json saved with a BOM; jsonc-parser reports it as a syntax error.
  const parsed = parseJsonc(stripByteOrderMark(text), errors)
  if (errors.length > 0) {
    console.warn(
      `Could not parse ${diagnosticName}: ${errors.map((e) => `offset ${e.offset} length ${e.length}`).join(', ')}`
    )
    return null
  }
  if (parsed === undefined) {
    return null
  }
  return isPlainObject(parsed) ? (parsed as HooksConfig) : null
}

/** Devin imports Claude hooks by default, so surface that overlap explicitly. */
export function readConfigFromMioOverlapDetail(
  config: HooksConfig & { read_config_from?: unknown }
): string | null {
  if (!isClaudeConfigImportEnabled(config.read_config_from)) {
    return null
  }

  return 'Devin read_config_from.claude is enabled; imported Claude hooks may fire alongside Devin hooks.'
}

function isClaudeConfigImportEnabled(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === true) {
    return true
  }
  if (raw === false) {
    return false
  }
  if (Array.isArray(raw)) {
    return raw.includes('claude')
  }
  if (!isPlainObject(raw)) {
    return false
  }
  return raw.claude !== false
}

export function mergeHookInstallDetail(base: string | null, extra: string | null): string | null {
  if (!extra) {
    return base
  }
  if (!base) {
    return extra
  }
  return `${base} ${extra}`
}

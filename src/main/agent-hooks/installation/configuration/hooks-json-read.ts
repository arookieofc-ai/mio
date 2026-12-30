import {
  readObservedFileAsync,
  readObservedFileSync as readFileSync
} from '../../../filesystem/file-content-observation'
import { stripByteOrderMark } from '../../../../shared/text/byte-order-mark'

import type {
  AgentHookInstallStatus,
  AgentHookTarget
} from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { isRecord } from '../../../../shared/validation/is-record'
import type { HooksConfig } from './hook-config-schema'
import {
  readCrashNulFilledHookConfigBackup,
  readCrashNulFilledHookConfigBackupAsync
} from './crash-nul-filled-hook-config-backup'

export const isPlainObject = isRecord

export type HooksJsonSnapshot = {
  /** null when the file does not exist or could not be read. */
  raw: string | null
  config: HooksConfig | null
  /** True when raw is not JSON at all; valid JSON of the wrong shape (such as []) is false. */
  unparsable?: boolean
}

export function parseHooksJson(raw: string): Pick<HooksJsonSnapshot, 'config' | 'unparsable'> {
  // JSON.parse rejects a decoded UTF-8 BOM.
  const content = stripByteOrderMark(raw)
  try {
    const parsed = JSON.parse(content)
    return { config: isPlainObject(parsed) ? parsed : null, unparsable: false }
  } catch {
    return { config: null, unparsable: true }
  }
}

export function parseHooksJsonText(raw: string): HooksConfig | null {
  return parseHooksJson(raw).config
}

function failedHooksRead(error: unknown): HooksJsonSnapshot {
  return isDefinitiveAbsence(error)
    ? { raw: null, config: {} }
    : { raw: null, config: null, unparsable: false }
}

// Generation guards need raw bytes and parsed config from the same read to detect concurrent saves.
export function readHooksJsonWithRaw(configPath: string): HooksJsonSnapshot {
  // Only confirmed absence permits an empty config; unreadable files must not be overwritten.
  let raw: string
  try {
    raw = readFileSync(configPath, 'utf-8')
  } catch (error) {
    return failedHooksRead(error)
  }
  // raw stays the blank bytes on disk, so the write that follows replaces them.
  const backup = readCrashNulFilledHookConfigBackup(configPath, raw, parseHooksJsonText)?.config
  return backup ? { raw, config: backup } : { raw, ...parseHooksJson(raw) }
}

export function readHooksJson(configPath: string): HooksConfig | null {
  return readHooksJsonWithRaw(configPath).config
}

export async function readHooksJsonWithRawAsync(configPath: string): Promise<HooksJsonSnapshot> {
  let raw: string
  try {
    raw = await readObservedFileAsync(configPath, 'utf-8')
  } catch (error) {
    return failedHooksRead(error)
  }
  const backup = (
    await readCrashNulFilledHookConfigBackupAsync(configPath, raw, parseHooksJsonText)
  )?.config
  return backup ? { raw, config: backup } : { raw, ...parseHooksJson(raw) }
}

export async function readHooksJsonAsync(configPath: string): Promise<HooksConfig | null> {
  return (await readHooksJsonWithRawAsync(configPath)).config
}

export function hooksJsonErrorStatus(
  agent: AgentHookTarget,
  configPath: string,
  detail: string,
  unparsable?: boolean
): AgentHookInstallStatus {
  return {
    agent,
    state: 'error',
    configPath,
    managedHooksPresent: false,
    detail,
    // Undefined when the failure is not about reading this file.
    ...(unparsable === undefined ? {} : { failureKind: unparsable ? 'parse' : 'read' })
  }
}

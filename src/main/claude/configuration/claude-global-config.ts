import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolveClaudeGlobalConfigFile } from './claude-folder-trust-file'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { stripByteOrderMark } from '../../../shared/text/byte-order-mark'

/** The global config a local Claude child launched with this env reads; null when missing or unreadable. */
export async function readClaudeGlobalConfig(
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform
): Promise<Record<string, unknown> | null> {
  const style = platform === 'win32' ? 'win32' : 'posix'
  const resolveArgs = {
    env,
    homeDir: (style === 'win32' ? env.USERPROFILE : env.HOME) || homedir(),
    style
  } as const
  const legacy = resolveClaudeGlobalConfigFile({ ...resolveArgs, exists: () => true })
  const present = await access(legacy).then(
    () => true,
    () => false
  )
  const configFile = present
    ? legacy
    : resolveClaudeGlobalConfigFile({ ...resolveArgs, exists: () => false })
  try {
    const parsed: unknown = JSON.parse(stripByteOrderMark(await readFile(configFile, 'utf8')))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

import { existsSync, realpathSync } from 'node:fs'
import { realpath } from 'node:fs/promises'

/** Match agent trust lookups that compare realpaths, including macOS /tmp symlinks. */
export function canonicalizeAgentTrustPath(p: string): string {
  try {
    if (existsSync(p)) {
      return realpathSync.native(p)
    }
  } catch {}
  return p
}

export async function canonicalizeAgentTrustPathAsync(p: string): Promise<string> {
  try {
    return await realpath(p)
  } catch {
    return p
  }
}

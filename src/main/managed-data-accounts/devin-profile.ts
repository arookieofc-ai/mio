import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { isRecord } from '../../shared/validation/is-record'
import { readPrivateProviderFile } from '../credentials/private-provider-file'

export function devinCredential(contents: string): string {
  let parsed: unknown
  try {
    parsed = parse(contents)
  } catch {
    throw new Error('Unsupported Devin credential format.')
  }
  const key = isRecord(parsed) && parsed.windsurf_api_key
  if (typeof key !== 'string' || !key.trim() || /[\p{C}\s]/u.test(key)) {
    throw new Error('Devin login did not save supported credentials.')
  }
  return key
}

// The Windows CLI may ignore redirected APPDATA. Bind the identity only at process launch.
export async function windowsDevinLaunchEnvironment(dataHome: string) {
  const directory = join(dataHome, 'devin')
  if (!(await lstat(dataHome)).isDirectory() || !(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid Devin account directory.')
  }
  const contents = await readPrivateProviderFile(join(directory, 'credentials.toml'))
  return {
    DEVIN_SESSIONS_DIR: join(directory, 'cli'),
    WINDSURF_API_KEY: devinCredential(contents),
    WINDSURF_API_SERVER_URL: 'https://server.codeium.com',
    WINDSURF_HOST_API_SERVER_URL: 'https://server.codeium.com'
  }
}

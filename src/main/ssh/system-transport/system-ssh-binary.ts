import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { posix, win32 } from 'node:path'

function systemSshPaths(platform: NodeJS.Platform): string[] {
  if (platform !== 'win32') {
    return ['/usr/bin/ssh', '/usr/local/bin/ssh', '/opt/homebrew/bin/ssh']
  }
  const systemRoot = process.env.SystemRoot || process.env.WINDIR
  return systemRoot ? [win32.join(systemRoot, 'System32', 'OpenSSH', 'ssh.exe')] : []
}

function* sshPathCandidates(platform: NodeJS.Platform): Generator<string> {
  const pathValue = process.env.PATH
  if (!pathValue) {
    return
  }
  const pathApi = platform === 'win32' ? win32 : posix
  const executable = platform === 'win32' ? 'ssh.exe' : 'ssh'
  for (const entry of pathValue.split(pathApi.delimiter)) {
    const directory = entry.trim().replace(/^"|"$/g, '')
    if (!directory) {
      continue
    }
    yield pathApi.join(directory, executable)
  }
}

async function pathExists(candidate: string): Promise<boolean> {
  try {
    await access(candidate)
    return true
  } catch {
    return false
  }
}

export async function findSystemSshAsync(): Promise<string | null> {
  for (const candidate of [
    ...systemSshPaths(process.platform),
    ...sshPathCandidates(process.platform)
  ]) {
    try {
      if ((await stat(candidate)).isFile()) {
        if (process.platform !== 'win32') {
          await access(candidate, constants.X_OK)
        }
        return candidate
      }
    } catch {
      continue
    }
  }
  return null
}

async function findSshOnPath(platform: NodeJS.Platform): Promise<string | null> {
  for (const candidate of sshPathCandidates(platform)) {
    try {
      if (!(await stat(candidate)).isFile()) {
        continue
      }
      if (platform !== 'win32') {
        await access(candidate, constants.X_OK)
      }
      return candidate
    } catch {
      continue
    }
  }
  return null
}

export async function findSystemSsh(): Promise<string | null> {
  if (process.env.MIO_SYSTEM_SSH_PATH) {
    return process.env.MIO_SYSTEM_SSH_PATH
  }
  for (const candidate of systemSshPaths(process.platform)) {
    if (await pathExists(candidate)) {
      return candidate
    }
  }
  return findSshOnPath(process.platform)
}

import { access, constants, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { runProcess } from '@mio/process-host'
import type {
  PythonEnvironment,
  PythonEnvironments
} from '../../../../../shared/editor/notebooks/notebook-kernel-types'

export function pythonBinaryInVenv(venvDir: string): string {
  return process.platform === 'win32'
    ? join(venvDir, 'Scripts', 'python.exe')
    : join(venvDir, 'bin', 'python')
}

export async function isExecutablePythonFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath)
    if (!info.isFile()) {
      return false
    }
    await access(filePath, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

export async function readPythonVersion(pythonPath: string): Promise<string | undefined> {
  try {
    const result = await runProcess({
      program: pythonPath,
      args: ['--version'],
      timeoutMs: 5_000
    })
    const output = (result.stdout || result.stderr).trim()
    const match = output.match(/Python\s+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/i)
    return match?.[1]
  } catch {
    return undefined
  }
}

async function readVenvCfgVersion(venvDir: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(venvDir, 'pyvenv.cfg'), 'utf8')
    const match = text.match(/^\s*version(?:_info)?\s*=\s*([0-9]+\.[0-9]+(?:\.[0-9]+)?)/m)
    return match?.[1]
  } catch {
    return undefined
  }
}

export async function checkPythonExternallyManaged(pythonPath: string): Promise<boolean> {
  try {
    const res = await runProcess({
      program: pythonPath,
      args: [
        '-c',
        'import os, sysconfig; p = os.path.join(sysconfig.get_path("stdlib") or "", "EXTERNALLY-MANAGED"); print("1" if os.path.exists(p) else "0")'
      ],
      timeoutMs: 5_000
    })
    return res.stdout.trim() === '1'
  } catch {
    return false
  }
}

export async function hasPythonIpykernel(pythonPath: string): Promise<boolean> {
  try {
    const res = await runProcess({
      program: pythonPath,
      args: ['-c', 'import ipykernel'],
      timeoutMs: 5_000
    })
    return res.code === 0
  } catch {
    return false
  }
}

async function findWorkspacePythonEnvs(
  filePath: string,
  rootPath: string | null,
  runWorkspaceInterpreters: boolean
): Promise<PythonEnvironment[]> {
  const results: PythonEnvironment[] = []
  const seen = new Set<string>()
  const searchDirs: string[] = []
  let cursor = dirname(filePath)
  const boundary = rootPath ? resolve(rootPath) : null
  for (let depth = 0; depth < 6; depth += 1) {
    searchDirs.push(cursor)
    if (boundary && resolve(cursor) === boundary) {
      break
    }
    const parent = dirname(cursor)
    if (parent === cursor) {
      break
    }
    cursor = parent
  }
  for (const dir of searchDirs) {
    for (const folder of ['.venv', 'venv', '.conda', 'env']) {
      const envDir = join(dir, folder)
      const bin = pythonBinaryInVenv(envDir)
      if (seen.has(bin) || !(await isExecutablePythonFile(bin))) {
        continue
      }
      seen.add(bin)
      const version = runWorkspaceInterpreters
        ? await readPythonVersion(bin)
        : await readVenvCfgVersion(envDir)
      results.push({ path: bin, name: folder, ...(version ? { version } : {}) })
    }
  }
  return results
}

async function findPathPythonEnvs(): Promise<PythonEnvironment[]> {
  const pathVar = process.env.PATH ?? ''
  const sep = process.platform === 'win32' ? ';' : ':'
  const names = process.platform === 'win32' ? ['python.exe', 'python3.exe'] : ['python3', 'python']
  const results: PythonEnvironment[] = []
  const seen = new Set<string>()
  for (const dir of pathVar.split(sep)) {
    const trimmed = dir.trim()
    if (!trimmed) {
      continue
    }
    for (const name of names) {
      const candidate = join(trimmed, name)
      const normKey = process.platform === 'win32' ? candidate.toLowerCase() : candidate
      if (
        seen.has(normKey) ||
        (process.platform === 'win32' && normKey.includes('\\microsoft\\windowsapps\\')) ||
        !(await isExecutablePythonFile(candidate))
      ) {
        continue
      }
      seen.add(normKey)
      const version = await readPythonVersion(candidate)
      if (!version) {
        continue
      }
      results.push({ path: candidate, name: basename(candidate, '.exe'), version })
      if (results.length >= 6) {
        return results
      }
    }
  }
  return results
}

export async function listPythonEnvironments(
  filePath: string,
  rootPath: string | null,
  runWorkspaceInterpreters: boolean
): Promise<PythonEnvironments> {
  const [workspace, path] = await Promise.all([
    findWorkspacePythonEnvs(filePath, rootPath, runWorkspaceInterpreters),
    findPathPythonEnvs()
  ])
  return { workspace, path }
}

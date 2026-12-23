import { readFile, realpath, stat } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { normalizeRuntimePathSeparators } from '../../../../shared/file-access/cross-platform-path'
import { resolveGitMetadataPath } from '../../../../shared/git/metadata/git-metadata-path'
import { parseGitdirMarkerPayload } from '../../../../shared/git/metadata/gitdir-marker-payload'

export type GitMarkerScanResult =
  | { status: 'valid'; rootPath: string }
  | { status: 'absent' | 'invalid' }

async function resolveRealPathAsync(path: string): Promise<string | null> {
  try {
    return await realpath(path)
  } catch {
    return null
  }
}

/** Filesystem fallback for genuine Git metadata when git cannot answer cleanly. */
export async function scanGitMarkerAsync(path: string): Promise<GitMarkerScanResult> {
  const realPath = await resolveRealPathAsync(path)
  if (realPath && realPath !== path) {
    const [lexicalScan, realPathScan] = await Promise.all([
      scanGitMarkerAncestorsAsync(path),
      scanGitMarkerAncestorsAsync(realPath)
    ])
    if (
      lexicalScan.status === 'valid' &&
      realPathScan.status === 'valid' &&
      (await pathsReferToSameEntryAsync(lexicalScan.rootPath, realPathScan.rootPath))
    ) {
      // Why: preserve lexical spellings, but let a cross-repo symlink bind to its real target.
      return lexicalScan
    }
    return realPathScan
  }
  return scanGitMarkerAncestorsAsync(path)
}

async function scanGitMarkerAncestorsAsync(path: string): Promise<GitMarkerScanResult> {
  for (const candidate of ancestorDirectories(path)) {
    if (!(await isInsideDotGitMarkerAsync(candidate, path))) {
      const worktreeMarker = await scanWorktreeMarkerAsync(candidate)
      if (worktreeMarker.status !== 'absent') {
        return worktreeMarker
      }
    }
    if (await hasValidBareRepoMarkerAsync(candidate)) {
      return { status: 'valid', rootPath: candidate }
    }
  }
  return { status: 'absent' }
}

export function ancestorDirectories(path: string): string[] {
  const directories: string[] = []
  let current = path
  while (true) {
    directories.push(current)
    const parent = dirname(current)
    if (parent === current) {
      return directories
    }
    current = parent
  }
}

async function isInsideDotGitMarkerAsync(rootPath: string, targetPath: string): Promise<boolean> {
  const relativePath = relative(rootPath, targetPath)
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return false
  }
  const firstSegment = relativePath.split(/[\\/]+/)[0]
  if (firstSegment === '.git') {
    return true
  }
  if (firstSegment.toLowerCase() !== '.git') {
    return false
  }
  return pathsReferToSameEntryAsync(join(rootPath, firstSegment), join(rootPath, '.git'))
}

async function pathsReferToSameEntryAsync(leftPath: string, rightPath: string): Promise<boolean> {
  try {
    const [leftStat, rightStat] = await Promise.all([stat(leftPath), stat(rightPath)])
    if (leftStat.ino !== 0 && leftStat.dev === rightStat.dev && leftStat.ino === rightStat.ino) {
      return true
    }
    const [leftReal, rightReal] = await Promise.all([realpath(leftPath), realpath(rightPath)])
    const leftRealPath = normalizeRuntimePathSeparators(leftReal)
    const rightRealPath = normalizeRuntimePathSeparators(rightReal)
    return process.platform === 'win32'
      ? leftRealPath.toLowerCase() === rightRealPath.toLowerCase()
      : leftRealPath === rightRealPath
  } catch {
    return false
  }
}

async function scanWorktreeMarkerAsync(worktreePath: string): Promise<GitMarkerScanResult> {
  const dotGit = join(worktreePath, '.git')
  let marker: Stats
  try {
    marker = await stat(dotGit)
  } catch {
    return { status: 'absent' }
  }

  if (marker.isDirectory()) {
    return (await hasValidGitDirectoryAsync(dotGit))
      ? { status: 'valid', rootPath: worktreePath }
      : { status: 'invalid' }
  }
  if (marker.isFile()) {
    let gitDir: string | null
    try {
      gitDir = parseGitdirFile(worktreePath, await readFile(dotGit, 'utf8'))
    } catch {
      return { status: 'invalid' }
    }
    return gitDir !== null && (await hasValidGitDirectoryAsync(gitDir))
      ? { status: 'valid', rootPath: worktreePath }
      : { status: 'invalid' }
  }
  return { status: 'invalid' }
}

function parseGitdirFile(basePath: string, content: string): string | null {
  const payload = parseGitdirMarkerPayload(content)
  return payload === null ? null : resolveGitMetadataPath(basePath, payload)
}

async function hasValidGitDirectoryAsync(gitDir: string): Promise<boolean> {
  return (
    (await hasValidCommonGitDirectoryAsync(gitDir)) ||
    (await hasValidLinkedWorktreeGitDirectoryAsync(gitDir))
  )
}

async function hasValidCommonGitDirectoryAsync(gitDir: string): Promise<boolean> {
  try {
    const [headStat, objectsStat, refsStat] = await Promise.all([
      stat(join(gitDir, 'HEAD')),
      stat(join(gitDir, 'objects')),
      stat(join(gitDir, 'refs'))
    ])
    return headStat.isFile() && objectsStat.isDirectory() && refsStat.isDirectory()
  } catch {
    return false
  }
}

async function hasValidLinkedWorktreeGitDirectoryAsync(gitDir: string): Promise<boolean> {
  try {
    const [headStat, commonDirStat] = await Promise.all([
      stat(join(gitDir, 'HEAD')),
      stat(join(gitDir, 'commondir'))
    ])
    if (!headStat.isFile() || !commonDirStat.isFile()) {
      return false
    }
    const commonDir = resolveGitMetadataPath(
      gitDir,
      await readFile(join(gitDir, 'commondir'), 'utf8')
    )
    return commonDir !== null && (await hasValidCommonGitDirectoryAsync(commonDir))
  } catch {
    return false
  }
}

async function hasValidBareRepoMarkerAsync(path: string): Promise<boolean> {
  return (
    (await hasValidCommonGitDirectoryAsync(path)) && !(await gitConfigDeclaresNonBareAsync(path))
  )
}

async function gitConfigDeclaresNonBareAsync(gitDir: string): Promise<boolean> {
  try {
    const config = await readFile(join(gitDir, 'config'), 'utf8')
    let inCoreSection = false
    for (const line of config.split(/\r?\n/)) {
      const section = line.match(/^\s*\[([^\]]+)\]/)
      if (section) {
        inCoreSection = section[1].trim().toLowerCase() === 'core'
        continue
      }
      const bare = line.match(/^\s*bare\s*=\s*(.*?)\s*$/i)
      if (inCoreSection && bare) {
        return isGitBooleanFalse(normalizeGitConfigValue(bare[1]))
      }
    }
    return false
  } catch {
    return false
  }
}

function normalizeGitConfigValue(value: string): string {
  const unescaped = stripGitConfigInlineComment(value).trim().replace(/\\"/g, '"')
  if (
    unescaped.length >= 2 &&
    ((unescaped.startsWith('"') && unescaped.endsWith('"')) ||
      (unescaped.startsWith("'") && unescaped.endsWith("'")))
  ) {
    return unescaped.slice(1, -1)
  }
  return unescaped
}

function stripGitConfigInlineComment(value: string): string {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (quote) {
      if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '#' || char === ';') {
      return value.slice(0, i)
    }
  }
  return value
}

function isGitBooleanFalse(value: string): boolean {
  return ['', 'false', 'no', 'off', '0'].includes(value.toLowerCase())
}

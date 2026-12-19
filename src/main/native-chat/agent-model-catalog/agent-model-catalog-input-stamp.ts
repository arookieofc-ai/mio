import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { BoundedMap } from '../../../shared/collections/bounded-map'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'
import {
  fileIdentity,
  resolveCommandPaths,
  stableStamp,
  type CommandStampInput,
  type FileIdentity
} from './agent-command-paths'
import { agentModelCatalogScriptEntry } from './agent-model-catalog-script-entry'

// Config files are small; anything larger keeps the cheaper file-identity stamp.
export const MAX_HASHED_CONFIG_BYTES = 1024 * 1024
const MAX_WRAPPER_BYTES = 4096
// Package roots sit above a bundle/dist/cli folder, never further up than this.
const PACKAGE_SUBDIRS = new Set(['bundle', 'dist', 'bin', 'lib', 'cli', 'build', 'out'])

const wrapperTargetCache = new BoundedMap<string, string | null>({ maxEntries: 64 })

/** Returns `undefined` on open/read failure, `null` when empty, oversized, or binary. */
async function readSmallTextFile(
  path: string,
  maxBytes: number
): Promise<string | null | undefined> {
  const opened = await openLocalRegularFile(path).catch(() => null)
  if (!opened) {
    return undefined
  }
  try {
    if (opened.stats.size === 0 || opened.stats.size > maxBytes) {
      return null
    }
    const bytes = await readLocalFileBounded(opened.handle, maxBytes, opened.stats.size)
    // Skip binary executables (ELF, Mach-O, PE) before decoding as UTF-8.
    if (bytes.includes(0)) {
      return null
    }
    return bytes.toString('utf8')
  } catch {
    return undefined
  } finally {
    await opened.handle.close().catch(() => undefined)
  }
}

function tokenizeSimpleShellLine(line: string): string[] {
  const tokens: string[] = []
  const pattern = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|(\S+)/g
  for (const match of line.matchAll(pattern)) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return tokens
}

function expandWrapperBaseDir(token: string, wrapperDir: string): string | null {
  const fromCmd = /^(?:%~dp0|%dp0%)[\\/]?/i.test(token)
  const expanded = fromCmd
    ? join(wrapperDir, token.replace(/^(?:%~dp0|%dp0%)[\\/]?/i, '').replace(/\\/g, '/'))
    : token.replace(/^(?:\$basedir|\$\{basedir\})(?=[\\/])/i, wrapperDir)
  if (/[`$%]/.test(expanded)) {
    return null
  }
  return isAbsolute(expanded) ? resolve(expanded) : null
}

function parseWrapperTarget(text: string, wrapperPath: string): string | null {
  const wrapperDir = dirname(wrapperPath)
  if (text.startsWith('#!')) {
    const lines = text.split(/\r?\n/)
    for (let index = lines.length - 1; index >= 1; index -= 1) {
      const trimmed = lines[index]!.trim()
      if (!trimmed || trimmed.startsWith('#')) {
        continue
      }
      const tokens = tokenizeSimpleShellLine(trimmed)
      if (tokens[0] !== 'exec' || tokens.length < 2) {
        continue
      }
      let cursor = 1
      if (tokens[cursor] === 'env' || tokens[cursor] === '/usr/bin/env') {
        cursor += 1
        while (tokens[cursor]?.startsWith('-')) {
          cursor += 1
        }
      }
      const program = tokens[cursor]
      if (!program) {
        continue
      }
      const interpreter = basename(program)
        .replace(/\.exe$/i, '')
        .toLowerCase()
      const script = agentModelCatalogScriptEntry(interpreter, tokens.slice(cursor + 1))
      const resolved = expandWrapperBaseDir(script ?? program, wrapperDir)
      if (resolved) {
        return resolved
      }
    }
    return null
  }
  // Windows npm/pnpm `.cmd` shims run `%dp0%\...\cli.js` after probing their own node.exe.
  const jsMatch = /["']?((?:%~dp0|%dp0%)[\\/]?[^"'%*\r\n]+?\.[cm]?js)["']?/i.exec(text)
  if (jsMatch) {
    return expandWrapperBaseDir(jsMatch[1]!, wrapperDir)
  }
  for (const match of text.matchAll(/["']?((?:%~dp0|%dp0%)[\\/]?[^"'%*\r\n]+?\.exe)["']?/gi)) {
    const candidate = expandWrapperBaseDir(match[1]!, wrapperDir)
    if (candidate && !/^(node|nodejs|bun|deno)\.exe$/i.test(basename(candidate))) {
      return candidate
    }
  }
  return null
}

function parseJsStubTarget(text: string, stubPath: string): string | null {
  if (!/\.[cm]?js$/i.test(stubPath)) {
    return null
  }
  const match =
    /(?:createRequire\([^)]*\)|require|import)\s*\(\s*["'](\.[^"'\r\n]+?\.[cm]?js)["']\s*\)/.exec(
      text
    )
  return match ? resolve(dirname(stubPath), match[1]!) : null
}

/** Returns `undefined` on transient I/O failure (not cached), `null` when confirmed non-wrapper. */
async function cachedWrapperTarget(
  entry: FileIdentity,
  parse: (text: string, path: string) => string | null,
  tag: 'wrapper' | 'stub'
): Promise<string | null | undefined> {
  if (entry.size === 0 || entry.size > MAX_WRAPPER_BYTES) {
    return null
  }
  const cacheKey = JSON.stringify([tag, ...entry.stamp])
  if (wrapperTargetCache.has(cacheKey)) {
    return wrapperTargetCache.get(cacheKey) ?? null
  }
  const text = await readSmallTextFile(entry.target, MAX_WRAPPER_BYTES)
  if (text === undefined) {
    return undefined
  }
  const target = text ? parse(text, entry.target) : null
  wrapperTargetCache.set(cacheKey, target)
  return target
}

/** Follow shell/.cmd wrappers and tiny JS launcher stubs, then stamp the owning package.json. */
async function installPackageStamps(
  entry: FileIdentity,
  failClosed = false
): Promise<unknown[] | null> {
  const stamps: unknown[] = []
  let effective = entry.target
  const wrapped = await cachedWrapperTarget(
    entry,
    (text, path) => parseWrapperTarget(text, path) ?? parseJsStubTarget(text, path),
    'wrapper'
  )
  if (failClosed && wrapped === undefined) {
    return null
  }
  if (wrapped && wrapped !== entry.target) {
    const wrappedIdentity = await fileIdentity(wrapped)
    if (failClosed && !wrappedIdentity) {
      return null
    }
    stamps.push(
      wrappedIdentity
        ? failClosed
          ? stableStamp(wrappedIdentity)
          : wrappedIdentity.stamp
        : [wrapped, 'unknown']
    )
    if (wrappedIdentity) {
      effective = wrappedIdentity.target
      const nested = /\.[cm]?js$/i.test(effective)
        ? await cachedWrapperTarget(wrappedIdentity, parseJsStubTarget, 'stub')
        : null
      if (failClosed && nested === undefined) {
        return null
      }
      if (nested && nested !== effective) {
        const nestedIdentity = failClosed ? await fileIdentity(nested) : null
        if (failClosed && !nestedIdentity) {
          return null
        }
        stamps.push(failClosed ? stableStamp(nestedIdentity!) : await fileStamp(nested))
      }
    }
  }
  let dir = dirname(effective)
  for (let depth = 0; depth <= 2; depth += 1) {
    const candidate = join(dir, 'package.json')
    const pkgInfo = await stat(candidate).catch((error: NodeJS.ErrnoException) =>
      failClosed && error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR'
        ? ('error' as const)
        : null
    )
    if (pkgInfo === 'error') {
      return null
    }
    if (pkgInfo?.isFile()) {
      const pkgIdentity = failClosed ? await fileIdentity(candidate) : null
      if (failClosed && !pkgIdentity) {
        return null
      }
      stamps.push(failClosed ? stableStamp(pkgIdentity!) : await fileStamp(candidate, true))
      break
    }
    const parent = dirname(dir)
    if (parent === dir || !PACKAGE_SUBDIRS.has(basename(dir).toLowerCase())) {
      break
    }
    dir = parent
  }
  return stamps
}

async function fileStamp(
  path: string,
  byContent = false,
  digestFor?: (bytes: Buffer) => string | undefined
): Promise<unknown> {
  try {
    const target = await realpath(path)
    const info = await stat(target)
    const identity = [target, info.ino, info.size, info.ctimeMs, info.mtimeMs]
    if (!byContent || !info.isFile() || info.size > MAX_HASHED_CONFIG_BYTES) {
      return identity
    }
    // A launch may atomically rewrite settings with identical bytes; a new inode or time with the
    // same bytes must not look like a change, or every probe would expire its own listing.
    try {
      const bytes = await readFile(target)
      const digest = digestFor?.(bytes) ?? createHash('sha256').update(bytes).digest('hex')
      return [target, 'sha256', digest]
    } catch {
      // A config that stats but cannot be read (e.g. Windows EBUSY) keeps the identity stamp.
      return identity
    }
  } catch {
    return [path, 'unknown']
  }
}

/** Observe executable + wrapper/script/package identity without running the CLI; null when unreadable so callers fail closed. */
export async function agentExecutableStamp(input: CommandStampInput): Promise<string | null> {
  const paths = input.command ? await resolveCommandPaths(input) : null
  const executableIdentity = paths ? await fileIdentity(paths.executable) : null
  const scriptIdentity =
    executableIdentity && paths?.script ? await fileIdentity(paths.script) : null
  const extras =
    executableIdentity && (!paths?.script || scriptIdentity)
      ? await installPackageStamps(scriptIdentity ?? executableIdentity, true)
      : null
  return extras
    ? JSON.stringify([
        stableStamp(executableIdentity!),
        scriptIdentity ? stableStamp(scriptIdentity) : null,
        extras
      ])
    : null
}

/** Observe install/config identity without running the CLI; config contents are only hashed. */
export async function agentModelCatalogInputStamp(input: {
  command: string
  prefixArgs?: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  configFiles?: readonly string[]
  configDigest?: (bytes: Buffer) => string
}): Promise<string> {
  const { executable, script } = await resolveCommandPaths(input)
  const executableIdentity = await fileIdentity(executable)
  const scriptIdentity = script ? await fileIdentity(script) : null
  const entryIdentity = script ? scriptIdentity : executableIdentity
  // Persisted Mio catalogs keep the package slot even for standalone executables.
  return JSON.stringify([
    executableIdentity?.stamp ?? [executable, 'unknown'],
    script ? (scriptIdentity?.stamp ?? [script, 'unknown']) : null,
    entryIdentity ? ((await installPackageStamps(entryIdentity)) ?? []) : [],
    await Promise.all(
      (input.configFiles ?? []).map((file) => fileStamp(file, true, input.configDigest))
    )
  ])
}

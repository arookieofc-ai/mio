import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'
import { isRunnableCommandAsync } from '../../../shared/shell/command-resolution/cli-fs-reads'
import {
  getExecutableNames,
  normalizePathEntry
} from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { agentModelCatalogScriptEntry } from './agent-model-catalog-script-entry'

// Config files are small; anything larger keeps the cheaper file-identity stamp.
export const MAX_HASHED_CONFIG_BYTES = 1024 * 1024
const MAX_WRAPPER_BYTES = 4096
// Package roots sit above a bundle/dist/cli folder, never further up than this.
const PACKAGE_SUBDIRS = new Set(['bundle', 'dist', 'bin', 'lib', 'cli', 'build', 'out'])

async function readSmallTextFile(path: string, maxBytes: number): Promise<string | null> {
  const opened = await openLocalRegularFile(path).catch(() => null)
  if (!opened) {
    return null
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
    return null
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

/** Follow shell/.cmd wrappers and tiny JS launcher stubs, then stamp the owning package.json. */
async function installPackageStamps(entryPath: string): Promise<unknown[]> {
  const target = await realpath(entryPath).catch(() => null)
  if (!target) {
    return []
  }
  const stamps: unknown[] = []
  let effective = target
  const text = await readSmallTextFile(target, MAX_WRAPPER_BYTES)
  if (text) {
    const wrapped = parseWrapperTarget(text, target) ?? parseJsStubTarget(text, target)
    if (wrapped && wrapped !== target) {
      stamps.push(await fileStamp(wrapped))
      const wrappedReal = await realpath(wrapped).catch(() => null)
      if (wrappedReal) {
        effective = wrappedReal
        const nestedText = await readSmallTextFile(wrappedReal, MAX_WRAPPER_BYTES)
        const nestedStub = nestedText ? parseJsStubTarget(nestedText, wrappedReal) : null
        if (nestedStub && nestedStub !== wrappedReal) {
          stamps.push(await fileStamp(nestedStub))
        }
      }
    }
  }
  let dir = dirname(effective)
  for (let depth = 0; depth <= 2; depth += 1) {
    const candidate = join(dir, 'package.json')
    const info = await stat(candidate).catch(() => null)
    if (info?.isFile()) {
      stamps.push(await fileStamp(candidate, true))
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

async function fileStamp(path: string, byContent = false): Promise<unknown> {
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
      const digest = createHash('sha256')
        .update(await readFile(target))
        .digest('hex')
      return [target, 'sha256', digest]
    } catch {
      // A config that stats but cannot be read (e.g. Windows EBUSY) keeps the identity stamp.
      return identity
    }
  } catch {
    return [path, 'unknown']
  }
}

/** Observe install/config identity without running the CLI; config contents are only hashed. */
export async function agentModelCatalogInputStamp(input: {
  command: string
  prefixArgs?: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  configFiles?: readonly string[]
}): Promise<string> {
  const pathEnv = input.env.PATH ?? input.env.Path ?? ''
  let executable = resolve(input.cwd, input.command)
  if (!isAbsolute(input.command) && !/[\\/]/.test(input.command)) {
    search: for (const entry of pathEnv.split(delimiter)) {
      const directory = normalizePathEntry(process.platform, entry)
      for (const name of getExecutableNames(process.platform, input.command)) {
        const candidate = resolve(input.cwd, directory, name)
        if (await isRunnableCommandAsync(process.platform, candidate)) {
          executable = candidate
          break search
        }
      }
    }
  }
  const interpreter = basename(input.command)
    .replace(/\.exe$/i, '')
    .toLowerCase()
  const operand = agentModelCatalogScriptEntry(interpreter, input.prefixArgs ?? [])
  const script = operand ? resolve(input.cwd, operand) : undefined
  return JSON.stringify([
    await fileStamp(executable),
    script ? await fileStamp(script) : null,
    await installPackageStamps(script ?? executable),
    await Promise.all((input.configFiles ?? []).map((file) => fileStamp(file, true)))
  ])
}

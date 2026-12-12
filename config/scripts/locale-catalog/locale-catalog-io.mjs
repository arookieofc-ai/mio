import fs from 'node:fs/promises'
import path from 'node:path'

export const LOCALES_DIR = path.join('src', 'renderer', 'src', 'i18n', 'locales')

export function parseLocaleArg(argv, acceptPositional = false) {
  const localeFlagIndex = argv.indexOf('--locale')
  if (localeFlagIndex !== -1 && argv[localeFlagIndex + 1]) {
    return argv[localeFlagIndex + 1]
  }
  return acceptPositional ? argv[2] : undefined
}

export async function loadCache(cachePath, filesystem = fs) {
  try {
    const raw = JSON.parse(await filesystem.readFile(cachePath, 'utf8'))
    return new Map(Object.entries(raw))
  } catch {
    return new Map()
  }
}

export async function saveCache(cachePath, cache, { sortKeys = false, filesystem = fs } = {}) {
  const entries = sortKeys
    ? [...cache.entries()].sort(([a], [b]) => a.localeCompare(b))
    : cache.entries()
  const raw = Object.fromEntries(entries)
  await filesystem.writeFile(cachePath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
}

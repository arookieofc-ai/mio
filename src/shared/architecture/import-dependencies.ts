import {
  isCaseInsensitiveRuntimeRoot,
  resolveRuntimePath,
  normalizeRuntimePathForComparison
} from '../file-access/cross-platform-path'
import type { SearchFileResult, SearchOptions } from '../file-search/code-search-types'
import { createModuleIndex, type ChangedFile } from './change-impact'
import { escapeRegex } from '../text/regex-escaping'
import {
  isArchitecturePath,
  MAX_FILE_REFERENCES,
  type FileReference,
  type ProjectDependency,
  type ProjectModule
} from './project-graph'

export const IMPORT_QUERY = String.raw`(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)['"]\.\.?/|^\s*from\s+\.+[\w.]+\s+import\b`
const JS_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/
const JS_IMPORT = /(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)['"](\.\.?\/[^'"]+)['"]/
const PY_IMPORT = /^\s*from\s+(\.+)([\w.]+)\s+import\b/
const JS_SUFFIXES = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts', '.json']

export function changedImportTargets(
  root: string,
  inventory: readonly string[],
  changes: readonly ChangedFile[]
) {
  const key = (path: string) => normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  const paths = new Set(changes.map((file) => key(file.path)))
  return new Set(paths.size ? inventory.filter((path) => paths.has(key(path))) : [])
}

// These names only narrow the search. Every candidate must resolve to a path in the inventory.
function targetedQuery(targets: ReadonlySet<string>) {
  const names = new Set<string>()
  let length = 0
  for (const path of targets) {
    if (!JS_FILE.test(path) && !path.endsWith('.py')) {
      continue
    }
    const parts = path.split('/')
    const stem = parts.pop()!.replace(/\.[^.]+$/, '')
    const name = escapeRegex(stem === 'index' || stem === '__init__' ? (parts.pop() ?? stem) : stem)
    if (!name || names.has(name) || length + name.length > 960) {
      continue
    }
    names.add(name)
    length += name.length + 1
    if (names.size === 64) {
      break
    }
  }
  if (!names.size) {
    return null
  }
  const pattern = [...names].join('|')
  return String.raw`['"]\.\.?/(?:[^'"]*/)?(?:${pattern})(?:/index)?(?:\.\w+)?['"]|^\s*from\s+\.+(?:\w+\.)*(?:${pattern})\s+import\b`
}

export function importSearches(
  rootPath: string,
  modules: ProjectModule[],
  inventory: readonly string[],
  targets: ReadonlySet<string>
): SearchOptions[] {
  const query = { rootPath, query: IMPORT_QUERY, useRegex: true, caseSensitive: true }
  if (inventory.length <= 500) {
    return [{ ...query, maxResults: 2000 }]
  }
  const owner = createModuleIndex({ version: 1, modules, dependencies: [] }, rootPath)
  const counts = new Map<string, number>()
  for (const file of inventory) {
    if (!JS_FILE.test(file) && !file.endsWith('.py')) {
      continue
    }
    const id = owner(file)
    if (id) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  const directories = modules.filter(
    (mod) =>
      mod.paths.length === 1 && mod.paths[0] !== mod.source.path && /^[\w./-]+$/.test(mod.paths[0])
  )
  const large = directories.filter((mod) => (counts.get(mod.id) ?? 0) > 80)
  const partitions = large.map((mod) => mod.paths[0])
  const exclusions = [
    '**/node_modules/**',
    '**/out/**',
    '**/dist/**',
    '**/target/**',
    '**/vendor/**',
    '**/.git/**'
  ]
  const extensions = '**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,astro,vue,svelte,py}'
  const searches = [...partitions, ''].map((prefix) => ({
    ...query,
    maxResults: prefix ? 500 : 1000,
    ...(prefix ? { includePattern: `${prefix}/${extensions}` } : {}),
    excludePattern: [
      ...exclusions,
      ...partitions
        .filter((path) => !prefix || path.startsWith(`${prefix}/`))
        .map((path) => `${path}/**`)
    ].join(',')
  }))
  const focused = targetedQuery(targets)
  if (focused) {
    searches.unshift({
      ...query,
      query: focused,
      caseSensitive: !isCaseInsensitiveRuntimeRoot(rootPath),
      maxResults: 500,
      excludePattern: exclusions.join(',')
    })
  }
  return searches
}

function importCandidates(path: string, line: string) {
  if (JS_FILE.test(path)) {
    if (/^\s*(?:\/\/|\/\*|\*)/.test(line)) {
      return []
    }
    const match = JS_IMPORT.exec(line)
    if (!match) {
      return []
    }
    const name = match[1]
    return [
      name,
      ...JS_SUFFIXES.map((ext) => name + ext),
      ...JS_SUFFIXES.map((ext) => `${name}/index${ext}`),
      ...(name.endsWith('.js') ? [`${name.slice(0, -3)}.ts`, `${name.slice(0, -3)}.tsx`] : [])
    ]
  }
  if (path.endsWith('.py')) {
    const match = PY_IMPORT.exec(line)
    if (match) {
      const name = '../'.repeat(match[1].length - 1) + match[2].replaceAll('.', '/')
      return [`${name}.py`, `${name}/__init__.py`]
    }
  }
  return []
}

export function findImportDependencies(
  root: string,
  inventory: readonly string[],
  modules: ProjectModule[],
  results: readonly SearchFileResult[],
  targets: ReadonlySet<string>
) {
  const owner = createModuleIndex({ version: 1, modules, dependencies: [] }, root)
  const files = new Map(
    inventory
      .filter(isArchitecturePath)
      .map((path) => [normalizeRuntimePathForComparison(resolveRuntimePath(root, path)), path])
  )
  const dependencies = new Map<string, ProjectDependency>()
  const focused = new Map<string, FileReference[]>()
  const references = new Map<string, FileReference[]>()
  let truncated = false
  for (const file of results) {
    const absolute = resolveRuntimePath(root, file.relativePath)
    const path = files.get(normalizeRuntimePathForComparison(absolute))
    if (!path) {
      continue
    }
    const from = owner(path)
    if (!from) {
      continue
    }
    const dir = absolute.slice(0, absolute.lastIndexOf('/') + 1)
    for (const match of file.matches) {
      if (match.line < 1) {
        continue
      }
      const candidates = importCandidates(path, match.lineContent)
      const target = candidates
        .map((name) => files.get(normalizeRuntimePathForComparison(resolveRuntimePath(dir, name))))
        .find(Boolean)
      const to = target && owner(target)
      if (!target || !to || path === target) {
        continue
      }
      const key = `${from}>${to}`
      const source = { path, line: match.line }
      if (to !== from && !dependencies.has(key)) {
        if (dependencies.size === 72) {
          truncated = true
          continue
        }
        dependencies.set(key, { from, to, label: `import ${candidates[0].slice(-64)}`, source })
      }
      const priority = targets.has(target)
      const groups = priority ? focused : references
      const groupKey = priority ? target : key
      const group = groups.get(groupKey) ?? []
      if (group.length === MAX_FILE_REFERENCES) {
        truncated = true
        continue
      }
      if (!group.some((ref) => ref.source.path === path && ref.target === target)) {
        group.push({ source, target })
      }
      groups.set(groupKey, group)
    }
  }
  const samples: FileReference[] = []
  // Round-robin across changed files first, then across module pairs.
  for (const collection of [focused, references]) {
    const groups = [...collection.values()]
    for (let row = 0; groups.some((group) => row < group.length); row++) {
      for (const group of groups) {
        if (!group[row]) {
          continue
        }
        if (samples.length === MAX_FILE_REFERENCES) {
          return { dependencies: [...dependencies.values()], references: samples, truncated: true }
        }
        samples.push(group[row])
      }
    }
  }
  return { dependencies: [...dependencies.values()], references: samples, truncated }
}

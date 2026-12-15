import { isArchitecturePath, type ProjectModule } from './project-graph'

const SOURCE_FILE =
  /\.(?:[mc]?[jt]sx?|vue|svelte|astro|css|scss|less|html|pyi?|go|rs|java|kt|cs|swift|c(?:pp|xx)?|h(?:pp)?|rb|php|dart|lua|ex|scala|sql|sh|ps1|ya?ml|toml|xml|gradle)$/i
const EXCLUDED =
  /(^|\/)(?:\.git|\.next|\.cache|node_modules|target|dist|build|coverage|vendor|__pycache__|\.venv|out)(?:\/|$)|(?:\.generated\.[^.]+|\.min\.js|lock\.yaml)$/
const MODULE_LIMIT = 22

type Group = { path: string; files: string[] }
function groupChildren(files: string[], parent: string): Group[] {
  const groups = new Map<string, string[]>()
  const start = parent ? parent.length + 1 : 0
  for (const file of files) {
    const slash = file.indexOf('/', start)
    const path = slash === -1 ? parent : file.slice(0, slash)
    const members = groups.get(path)
    if (members) {
      members.push(file)
    } else {
      groups.set(path, [file])
    }
  }
  return Array.from(groups, ([path, files]) => ({ path, files })).sort(
    (a, b) => b.files.length - a.files.length
  )
}

function split(group: Group, slots: number): Group[] {
  let children = groupChildren(group.files, group.path)
  while (children.length === 1 && children[0].path !== group.path) {
    group = children[0]
    children = groupChildren(group.files, group.path)
  }
  if (children.length < 2) {
    return [group]
  }
  const promote = children
    .filter((child) => child.path !== group.path && child.files.length >= group.files.length / 20)
    .slice(0, Math.min(slots, 3))
  if (!promote.length) {
    return [group]
  }
  const rest = children.filter((child) => !promote.includes(child)).flatMap((child) => child.files)
  if (rest.length) {
    promote.push({ path: group.path, files: rest })
  }
  return promote
}

function entryFile(files: string[]) {
  const rank = (file: string) =>
    file.split('/').length +
    (/\b(index|main|app|lib|mod|__init__)\./i.test(file) ? 0 : 10) +
    (/\b(?:test|spec|fixture)\b/.test(file) ? 20 : 0)
  return files.reduce((winner, path) => (rank(path) < rank(winner) ? path : winner))
}

export function groupSourceFiles(paths: readonly string[]) {
  const files = paths
    .filter(
      (path) =>
        isArchitecturePath(path) &&
        !EXCLUDED.test(path) &&
        (SOURCE_FILE.test(path) ||
          /(^|\/)(package\.json|go\.mod|Dockerfile|Makefile)$/.test(path) ||
          /^[^/]+\.json$/.test(path))
    )
    .sort()
  const roots = groupChildren(files, '')
  const rootFiles = roots.find((group) => !group.path)?.files ?? []
  const groups = roots
    .filter((group) => group.path)
    .slice(0, MODULE_LIMIT - (rootFiles.length ? 1 : 0))
  const rootGroups =
    groups.length === 0
      ? rootFiles.slice(0, MODULE_LIMIT).map((path) => ({ path, files: [path] }))
      : rootFiles.length
        ? [{ path: '', files: rootFiles.slice(0, 64) }]
        : []
  const done = new Set<Group>()
  while (groups.length + rootGroups.length < MODULE_LIMIT) {
    const candidate = groups
      .filter((group) => !done.has(group) && group.files.length >= Math.max(3, files.length / 15))
      .sort((a, b) => b.files.length - a.files.length)[0]
    if (!candidate) {
      break
    }
    const parts = split(candidate, MODULE_LIMIT - rootGroups.length - groups.length)
    if (parts.length < 2) {
      done.add(candidate)
    } else {
      groups.splice(groups.indexOf(candidate), 1, ...parts)
    }
  }
  const all = [...groups, ...rootGroups]
  const modules: ProjectModule[] = all.map((group, i) => {
    const path = entryFile(group.files)
    const name = group.path.split('/').pop() || '/'
    const full = all.some((other) => other !== group && other.path.split('/').pop() === name)
      ? group.path
      : name
    return {
      id: `directory-${i}`,
      label: full.slice(-48),
      description: (group.path || '/').slice(-160),
      paths: group.path ? [group.path] : group.files,
      source: { path, line: 1 },
      checks: []
    }
  })
  return { modules, truncated: all.reduce((sum, g) => sum + g.files.length, 0) < files.length }
}

import { basename, posix, relative, sep } from 'node:path'
import {
  parseTestCounterpartName,
  testCounterpartFileNames,
  testSubjectStems
} from '../../../shared/editor/test-counterpart-names'
import type { OpenIdeaTestCounterparts } from '../../../shared/rpc-contract/editor/openidea-test-navigation'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import { canonicalProjectPath } from './openidea-project-path'
import { proposeOpenIdeaTest } from './openidea-test-creation'
import type { TestProjectRoot } from './openidea-test-scaffold'

type ProjectRoot = TestProjectRoot
type Candidate = { path: string; rank: number; order: number }
const MAX_TEST_COUNTERPART_RESULTS = 40
const conventionalTestFolders = new Set(['test', 'tests', '__tests__', 'spec', '__specs__'])

function pathRoot(path: string, roots: readonly ProjectRoot[]) {
  let closest: ProjectRoot | undefined
  for (const root of roots) {
    if (
      (!root.path || path.startsWith(`${root.path}/`)) &&
      (!closest || root.path.length > closest.path.length)
    ) {
      closest = root
    }
  }
  return closest
}

function isTestFile(path: string, root: ProjectRoot | undefined): boolean {
  const name = parseTestCounterpartName(posix.basename(path))
  return (
    root?.kind === 'test' ||
    root?.kind === 'testResources' ||
    Boolean(name && testSubjectStems(name).length) ||
    posix
      .dirname(path)
      .split('/')
      .some((segment) => conventionalTestFolders.has(segment))
  )
}

function packagePath(path: string, root: ProjectRoot | undefined) {
  const insideRoot = root?.path ? path.slice(root.path.length + 1) : path
  return posix
    .dirname(insideRoot)
    .split('/')
    .filter((part) => part !== 'src' && !conventionalTestFolders.has(part))
    .join('/')
}

function rankCounterpart(
  own: string,
  path: string,
  ownScope: ProjectRoot | undefined,
  scope: ProjectRoot | undefined
) {
  if (posix.dirname(own) === posix.dirname(path)) {
    return 2_000
  }
  const mirror = packagePath(own, ownScope) === packagePath(path, scope)
  const a = own.split('/')
  const b = path.split('/')
  let shared = 0
  while (shared < a.length - 1 && a[shared] === b[shared]) {
    shared++
  }
  return (mirror ? 1_000 : 0) + shared
}

export async function searchOpenIdeaTestCounterparts(
  binary: string,
  owner: OpenIdeaProjectOwner,
  file: string,
  className?: string
): Promise<OpenIdeaTestCounterparts> {
  const name = parseTestCounterpartName(basename(file))
  if (!name) {
    return { direction: 'test', files: [], indexing: false, truncated: false }
  }
  const { root } = owner
  const { server, release } = await acquireOpenIdeaProject(binary, owner)
  try {
    const [{ indexing }, { roots }] = await Promise.all([
      server.invoke<{ indexing: boolean }>('index_status', {}),
      server.invoke<{ roots: ProjectRoot[] }>('project_roots', {})
    ])
    const own = relative(root, file).split(sep).join('/')
    const ownScope = pathRoot(own, roots)
    const direction = isTestFile(own, ownScope) ? 'source' : 'test'
    const names = testCounterpartFileNames(name, direction, className)
    const groups = await Promise.all(
      names.map((name) => server.invoke<string[]>('find_files_named', { name }))
    )
    const ranked: Candidate[] = []
    for (const indexed of new Set(groups.flat())) {
      const path = relative(root, indexed).split(sep).join('/')
      if (!path || path === own || path === '..' || path.startsWith('../')) {
        continue
      }
      const scope = pathRoot(path, roots)
      if (scope?.kind === 'excluded' || isTestFile(path, scope) !== (direction === 'test')) {
        continue
      }
      ranked.push({
        path: indexed,
        rank: rankCounterpart(own, path, ownScope, scope),
        order: names.indexOf(posix.basename(path))
      })
    }
    ranked.sort((a, b) => b.rank - a.rank || a.order - b.order || a.path.localeCompare(b.path))
    const files = new Set<string>()
    const validated = await Promise.all(
      ranked
        .slice(0, MAX_TEST_COUNTERPART_RESULTS * 2)
        .map(({ path }) => canonicalProjectPath(root, path).catch(() => null))
    )
    for (const candidate of validated) {
      if (candidate && candidate !== file) {
        const path = relative(root, candidate).split(sep).join('/')
        const scope = pathRoot(path, roots)
        if (
          scope?.kind !== 'excluded' &&
          isTestFile(path, scope) === (direction === 'test') &&
          names.includes(posix.basename(path))
        ) {
          files.add(path)
        }
      }
    }
    const truncated = files.size > MAX_TEST_COUNTERPART_RESULTS || ranked.length > validated.length
    const creation =
      owner.worktreeId && direction === 'test' && !indexing && !truncated && !ranked.length
        ? await proposeOpenIdeaTest({
            server,
            root,
            file,
            source: own,
            name,
            sourceScope: ownScope,
            roots,
            caller: owner.caller,
            workspaceId: owner.worktreeId
          }).catch(() => undefined)
        : undefined
    return {
      direction,
      files: [...files].slice(0, MAX_TEST_COUNTERPART_RESULTS),
      indexing,
      truncated,
      ...(creation && { creation })
    }
  } finally {
    release()
  }
}

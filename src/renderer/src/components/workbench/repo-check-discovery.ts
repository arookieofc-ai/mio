import {
  profileRepoChecks,
  type DetectedRepoProfile
} from '../../../../shared/harness/repo-check-profiler'

export type RepoProfileReader = {
  list: (dir: string) => Promise<{ name: string }[]>
  read: (filePath: string) => Promise<{ content: string; isBinary: boolean }>
}

const EMPTY_PROFILE: DetectedRepoProfile = {
  ecosystem: 'unknown',
  checks: [],
  preCommitCommands: [],
  verifyCommand: null
}

async function readTextIfPresent(
  root: string,
  entries: ReadonlySet<string>,
  fileName: string,
  read: RepoProfileReader['read']
): Promise<string | undefined> {
  if (!entries.has(fileName)) {
    return undefined
  }
  try {
    const file = await read(`${root}/${fileName}`)
    return file.isBinary ? undefined : file.content
  } catch {
    return undefined
  }
}

export async function discoverRepoCheckProfile(
  rootPath: string | null,
  connectionId?: string,
  reader?: Partial<RepoProfileReader>
): Promise<DetectedRepoProfile> {
  if (!rootPath) {
    return EMPTY_PROFILE
  }
  const root = rootPath.replace(/[\\/]+$/, '')
  const read: RepoProfileReader['read'] =
    reader?.read ?? ((filePath) => window.api.fs.readFile({ filePath, connectionId }))
  const list: RepoProfileReader['list'] =
    reader?.list ?? ((dirPath) => window.api.fs.readDir({ dirPath, connectionId }))

  let rootEntries: string[] = []
  let listed = false
  try {
    const items = await list(root)
    rootEntries = items.map((item) => item.name)
    listed = true
  } catch {
    // Fall back to probing common manifests when directory listing is unavailable.
    rootEntries = ['package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'Makefile']
  }
  const entrySet = new Set(rootEntries)
  const [packageJsonText, cargoTomlText, goModText, pyprojectTomlText, makefileText] =
    await Promise.all([
      readTextIfPresent(root, entrySet, 'package.json', read),
      listed ? Promise.resolve(undefined) : readTextIfPresent(root, entrySet, 'Cargo.toml', read),
      listed ? Promise.resolve(undefined) : readTextIfPresent(root, entrySet, 'go.mod', read),
      readTextIfPresent(root, entrySet, 'pyproject.toml', read),
      readTextIfPresent(root, entrySet, 'Makefile', read)
    ])

  const effectiveEntries = listed
    ? rootEntries
    : [
        ...(packageJsonText !== undefined ? ['package.json'] : []),
        ...(cargoTomlText !== undefined ? ['Cargo.toml'] : []),
        ...(goModText !== undefined ? ['go.mod'] : []),
        ...(pyprojectTomlText !== undefined ? ['pyproject.toml'] : []),
        ...(makefileText !== undefined ? ['Makefile'] : [])
      ]

  return profileRepoChecks({
    rootEntries: effectiveEntries,
    packageJsonText,
    pyprojectTomlText,
    makefileText
  })
}

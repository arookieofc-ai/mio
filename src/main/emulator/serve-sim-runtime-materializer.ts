import { runProcess } from '@mio/process-host'
import { mkdir, readdir, readFile, realpath, rename, rm, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathExists } from '../filesystem/path-exists'
import { copyPath } from '../../shared/copy-path'

export type ServeSimRuntimeMaterializerOptions = {
  bundledPackageDir: string
  targetRootDir: string
  version: string
  clearQuarantine?: (dir: string) => void | Promise<void>
}

async function defaultClearQuarantine(dir: string): Promise<void> {
  if (process.platform !== 'darwin') {
    return
  }
  // Clear only quarantine: copied simulator dylibs have no Gatekeeper ticket, but other xattrs must survive.
  const result = await runProcess({
    program: '/usr/bin/xattr',
    args: ['-rd', 'com.apple.quarantine', dir],
    timeoutMs: 30_000
  })
  if (result.code !== 0 || result.timedOut) {
    throw new Error(result.stderr.trim() || `xattr exited with code ${String(result.code)}`)
  }
}

async function pruneStaleServeSimRuntimes(
  targetRootDir: string,
  keepVersion: string
): Promise<void> {
  let entries: string[]
  try {
    entries = await readdir(targetRootDir)
  } catch {
    return
  }
  for (const entryName of entries) {
    if (entryName === keepVersion) {
      continue
    }
    try {
      await rm(join(targetRootDir, entryName), { recursive: true, force: true })
    } catch {
      // Old-version cleanup is best-effort; a locked file must not block materialization.
    }
  }
}

async function readDependencyNames(packageDir: string): Promise<string[]> {
  const manifest: unknown = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
  if (!manifest || typeof manifest !== 'object' || !('dependencies' in manifest)) {
    return []
  }
  const { dependencies } = manifest
  return dependencies && typeof dependencies === 'object' ? Object.keys(dependencies) : []
}

// Link bare imports to bundled dependencies; moved bundles make existing links stale.
async function bundledDependencyLinks(
  bundledPackageDir: string,
  runtimeNodeModulesDir: string
): Promise<{ linkPath: string; targetPath: string }[]> {
  const bundledNodeModulesDir = dirname(await realpath(bundledPackageDir))
  const candidates = (await readDependencyNames(bundledPackageDir)).map((name) => ({
    linkPath: join(runtimeNodeModulesDir, name),
    targetPath: join(bundledNodeModulesDir, name)
  }))
  const present = await Promise.all(candidates.map(({ targetPath }) => pathExists(targetPath)))
  return candidates.filter((_, index) => present[index])
}

async function isMaterializedRuntimeCurrent(
  bundledPackageDir: string,
  versionDir: string
): Promise<boolean> {
  const nodeModulesDir = join(versionDir, 'node_modules')
  if (!(await pathExists(join(nodeModulesDir, 'serve-sim', 'dist', 'serve-sim.js')))) {
    return false
  }
  try {
    const links = await bundledDependencyLinks(bundledPackageDir, nodeModulesDir)
    const checks = await Promise.all(
      links.map(
        async ({ linkPath, targetPath }) =>
          (await realpath(linkPath)) === (await realpath(targetPath))
      )
    )
    return checks.every(Boolean)
  } catch {
    return false
  }
}

// Relocate the whole package for relative helper/dylib paths while preserving the signed bundle.
export async function materializeServeSimRuntime(
  options: ServeSimRuntimeMaterializerOptions
): Promise<string | null> {
  const { bundledPackageDir, targetRootDir, version } = options
  const clearQuarantine = options.clearQuarantine ?? defaultClearQuarantine
  const targetDir = join(targetRootDir, version)
  const packageDir = join(targetDir, 'node_modules', 'serve-sim')
  if (await isMaterializedRuntimeCurrent(bundledPackageDir, targetDir)) {
    return packageDir
  }
  const stagingDir = join(targetRootDir, `.staging-${version}-${process.pid}`)
  const stagingNodeModulesDir = join(stagingDir, 'node_modules')
  try {
    await mkdir(targetRootDir, { recursive: true })
    await pruneStaleServeSimRuntimes(targetRootDir, version)
    await rm(stagingDir, { recursive: true, force: true })
    await rm(targetDir, { recursive: true, force: true })
    const stagingPackageDir = join(stagingNodeModulesDir, 'serve-sim')
    // Why realpath: cp copies a symlinked package dir (pnpm layout) as a link back into the bundle.
    await copyPath(await realpath(bundledPackageDir), stagingPackageDir, { recursive: true })
    // Why before linking: the recursive xattr walk must not reach into the signed bundle.
    await clearQuarantine(stagingPackageDir)
    for (const { linkPath, targetPath } of await bundledDependencyLinks(
      bundledPackageDir,
      stagingNodeModulesDir
    )) {
      await mkdir(dirname(linkPath), { recursive: true })
      await symlink(targetPath, linkPath, 'junction')
    }
    try {
      await rename(stagingDir, targetDir)
    } catch (error) {
      // Another app instance sharing userData may have finished first.
      if (!(await isMaterializedRuntimeCurrent(bundledPackageDir, targetDir))) {
        throw error
      }
    }
    return (await isMaterializedRuntimeCurrent(bundledPackageDir, targetDir)) ? packageDir : null
  } catch {
    return null
  } finally {
    await rm(stagingDir, { recursive: true, force: true })
  }
}

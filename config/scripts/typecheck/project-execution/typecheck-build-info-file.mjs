import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'

// Compiler-versioned build info keyed by project path; `.cache/` is untracked and can be evicted freely.
export function resolveTypecheckBuildInfoFile(config, root, compiler, version) {
  const project = relative(root, resolve(root, config))
  const identity = createHash('sha256').update(project).digest('hex').slice(0, 12)
  const cacheDirectory = join(root, '.cache', 'typecheck', compiler, version)
  mkdirSync(cacheDirectory, { recursive: true })
  return join(cacheDirectory, `${basename(config, '.json')}-${identity}.tsbuildinfo`)
}

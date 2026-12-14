import assert from 'node:assert/strict'
import { extname, relative, resolve, sep } from 'node:path'
import { runProcessSync } from '@mio/process-host'

export function runBenchmarkGit(root, args) {
  return runProcessSync({
    program: 'git',
    args,
    cwd: root,
    timeoutMs: 10_000,
    maxOutputBytes: 1024 * 1024,
    env: { ...process.env, MIO_BACKGROUND_LAUNCH: '1' }
  })
}

function benchmarkGitOutput(root, ...args) {
  const result = runBenchmarkGit(root, args)
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.outputTruncated, false)
  return result.stdout
}

export function resolveBenchmarkCommit(root, ref) {
  return benchmarkGitOutput(
    root,
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${ref}^{commit}`
  ).trim()
}

export function baselineTypeScriptSource(root, commit, roots = ['src']) {
  const changed = new Set(
    benchmarkGitOutput(root, 'diff', '--no-renames', '--name-only', commit, '--', ...roots).split(
      /\r?\n/
    )
  )
  return {
    name: 'benchmark-baseline-typescript',
    setup(builder) {
      builder.onLoad({ filter: /\.tsx?$/ }, ({ path }) => {
        const file = relative(root, path).split(sep).join('/')
        if (!changed.has(file)) {
          return undefined
        }
        return {
          contents: benchmarkGitOutput(root, 'show', `${commit}:${file}`),
          loader: file.endsWith('.tsx') ? 'tsx' : 'ts'
        }
      })
    }
  }
}

export function listBenchmarkModulePaths(root, commit, modulePaths) {
  const listed = benchmarkGitOutput(root, 'ls-tree', '--name-only', commit, '--', ...modulePaths)
  return new Set(listed.trim().split('\n'))
}

export function resolvePinnedBenchmarkSource(root, commit) {
  const resolved = new Map()
  const extensions = ['.tsx', '.ts', '.jsx', '.js', '.css', '.json']
  return ({ resolveDir, path }) => {
    if (typeof commit !== 'string') {
      return undefined
    }
    const target = relative(root, resolve(resolveDir, path)).split(sep).join('/')
    if (!target.startsWith('src/')) {
      return undefined
    }
    if (!resolved.has(target)) {
      const candidates = extname(target)
        ? [target]
        : [
            ...extensions.map((extension) => target + extension),
            ...extensions.map((extension) => `${target}/index${extension}`)
          ]
      const paths = listBenchmarkModulePaths(root, commit, candidates)
      const modulePath = candidates.find((candidate) => paths.has(candidate))
      assert(modulePath, `Pinned benchmark source is absent: ${commit}:${target}`)
      resolved.set(target, resolve(root, modulePath))
    }
    return { path: resolved.get(target) }
  }
}

import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { build } from 'esbuild'

const bundled = await build({
  entryPoints: ['src/shared/quick-open/quick-open-filter.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent'
})
const { shouldExcludeQuickOpenRelPath: after, createQuickOpenExclusionMatcher } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
)
// Original production predicate, including its exact boundary check.
function before(relPath, prefixes) {
  for (const prefix of prefixes) {
    if (relPath === prefix) {
      return true
    }
    if (relPath.length > prefix.length && relPath.startsWith(`${prefix}/`)) {
      return true
    }
  }
  return false
}
for (const predicate of [before, after]) {
  assert.equal(predicate('packages/app', ['packages/app']), true)
  assert.equal(predicate('packages/app/file.ts', ['packages/app']), true)
  assert.equal(predicate('packages/app2/file.ts', ['packages/app']), false)
}
const mixed = ['src', 'packages/app', 'packages/app-tools', 'packages/lib', 'packages/lib/sub']
const isExcluded = createQuickOpenExclusionMatcher(mixed)
for (const path of [
  ...mixed,
  'packages/app/index.ts',
  'packages/app2/file.ts',
  'lib/sub',
  'src2'
]) {
  assert.equal(isExcluded(path), before(path, mixed))
}
const files = Array.from(
  { length: 100000 },
  (_, index) => `src/components/group-${index % 100}/file-${index}.tsx`
)
function run(match) {
  let excluded = 0
  for (const file of files) {
    excluded += Number(match(file))
  }
  return excluded
}
function measure(scan) {
  scan()
  const samples = []
  for (let index = 0; index < 5; index++) {
    const start = performance.now()
    scan()
    samples.push(performance.now() - start)
  }
  return samples.sort((a, b) => a - b)[2]
}
const results = []
for (const count of [0, 10, 100, 500]) {
  const prefixes = Array.from({ length: count }, (_, index) => `nested-worktrees/worktree-${index}`)
  const scanBefore = () => run((path) => before(path, prefixes))
  const scanAfter = () => run((path) => after(path, prefixes))
  const scanIndexed = () => run(createQuickOpenExclusionMatcher(prefixes))
  const expected = scanBefore()
  assert.equal(scanAfter(), expected)
  assert.equal(scanIndexed(), expected)
  results.push({
    files: files.length,
    exclusions: count,
    beforeMs: measure(scanBefore),
    afterMs: measure(scanAfter),
    indexedMs: measure(scanIndexed)
  })
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, results }, null, 2))

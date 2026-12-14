import assert from 'node:assert/strict'
import { relative, resolve, sep } from 'node:path'
import { build } from 'esbuild'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { resolveBenchmarkCommit, runBenchmarkGit } from '../measurement/pinned-benchmark-source.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const mobileBudget = process.argv[4] === 'mobile-budget'

async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        import { editFilesFromToolPair } from './src/shared/native-chat/tools/native-chat-edit-normalize'
        import { buildMobileDiffLines } from './mobile/src/source-control/review/diff-state/mobile-diff-lines'
        import { buildGitHubPrFileDiffPreview } from './mobile/src/tasks/hosted-review/github-pr-file-diff'
        export function chat(original, modified) {
          return editFilesFromToolPair({
            name: 'Edit', state: 'completed',
            input: { file_path: 'src/model.ts', old_string: original, new_string: modified }
          })
        }
        export const mobile = (original, modified, ignoreTrimWhitespace = true) =>
          buildMobileDiffLines(original, modified, { ignoreTrimWhitespace })
        export const review = (original, modified, limit = 400) =>
          buildGitHubPrFileDiffPreview(original, modified, limit)
      `
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    plugins: ref
      ? [
          {
            name: 'pinned-line-diff',
            setup(builder) {
              builder.onLoad({ filter: /\.ts$/ }, ({ path }) => {
                const file = relative(root, path).split(sep).join('/')
                if (!file.startsWith('mobile/src/') && !file.startsWith('src/')) {
                  return undefined
                }
                const source = runBenchmarkGit(root, ['show', `${ref}:${file}`])
                assert.equal(source.code, 0, source.stderr)
                assert.equal(source.outputTruncated, false)
                return { contents: source.stdout, loader: 'ts' }
              })
            }
          }
        ]
      : []
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
  )
}

const implementations = { before: await load(commit), after: await load() }

function verify(original, modified) {
  for (const pipeline of ['chat', 'mobile', 'review']) {
    assert.deepStrictEqual(
      implementations.after[pipeline](original, modified),
      implementations.before[pipeline](original, modified),
      pipeline
    )
  }
}

function verifyRepeatedLines() {
  const examples = ['']
  for (let length = 1; length <= 5; length++) {
    for (let value = 0; value < 2 ** length; value++) {
      examples.push(value.toString(2).padStart(length, '0').split('').join('\n'))
    }
  }
  for (const original of examples) {
    for (const modified of examples) {
      verify(original, modified)
    }
  }
}

verifyRepeatedLines()
verify(' a\nb\n \nc\n', 'a \r\n  b\r\n\r\nc')
verify('文档\n😀\nfoo\n', '文档\nfoo\n😀')
verify('\ra\r\r\n\r\n \nword\r', 'a\r\nb\nc\r')
verify('x\n'.repeat(50_000), 'y\n')
verify('a\n'.repeat(25_000), 'b\n'.repeat(25_000))
for (const length of [31, 32, 33, 63, 64, 65, 399, 400, 401, 446, 447, 448]) {
  verify('a\n'.repeat(length), 'b\n'.repeat(length))
  verify('a\n'.repeat(length), 'b\n'.repeat(length) + 'a\n'.repeat(length))
}
let seed = 0xfeed
function repeatedLine() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return String((seed >>> 8) % 11)
}
for (const length of [31, 32, 33, 63, 64, 65, 95, 96, 97, 255, 256, 257]) {
  for (const offset of [-1, 0, 1, 65]) {
    const original = Array.from({ length }, repeatedLine).join('\n')
    const modified = Array.from({ length: length + offset }, repeatedLine).join('\n')
    verify(original, modified)
    verify(modified, original)
  }
}

const sharedPrefix = ' identical\r\n'.repeat(1000)
const oldText = `${sharedPrefix}x\nz\ny\n`
const newText = `${sharedPrefix} x\ny\nz\n`
for (const limit of [-1, 0, 1, 2.5, 400, 1001, 1003, Infinity, Number.NaN]) {
  assert.deepStrictEqual(
    implementations.after.review(oldText, newText, limit),
    implementations.before.review(oldText, newText, limit)
  )
}
assert.deepStrictEqual(
  implementations.after.mobile(oldText, newText, false),
  implementations.before.mobile(oldText, newText, false)
)

function fixture(count, change) {
  const original = Array.from({ length: count }, (_, index) =>
    index % 5 === 3 ? '}' : `  const value${index} = input[${index}]`
  )
  const modified = original.map((line, index) =>
    change(index) ? `  return changed(${index})` : line
  )
  return [original.join('\r\n'), modified.join('\n')]
}

const defaultWorkloads = [
  ['snippet', 512, ...fixture(12, (index) => index === 5)],
  ['middle', 32, ...fixture(400, (index) => index === 200)],
  ['first and last', 32, ...fixture(400, (index) => index === 0 || index === 399)],
  ['scattered', 32, ...fixture(400, (index) => index % 19 === 0)],
  ['alternating', 32, ...fixture(400, (index) => index % 2 === 0)],
  ['rewrite', 32, ...fixture(400, () => true)],
  ['over cap', 8, ...fixture(2000, (index) => index % 90 === 0)]
]

function mobileBudgetWorkloads() {
  const [original, unchanged] = fixture(2000, () => false)
  const lines = unchanged.split('\n')
  return [
    ['single edit', 1, ...fixture(2000, (index) => index === 200)],
    ['sparse', 1, ...fixture(2000, (index) => index % 90 === 0)],
    ['rewrite', 1, ...fixture(2000, () => true)],
    ['separate regions', 1, ...fixture(2000, (index) => index % 310 < 180)],
    ['same length rename', 1, original, unchanged.replaceAll('value', 'reply')],
    ['repeated lines', 1, 'x\n'.repeat(2000), 'y\n'.repeat(2000)],
    ['insert above budget', 1, original, 'added\n'.repeat(300) + unchanged],
    ['move', 1, original, [...lines.slice(200), ...lines.slice(0, 200)].join('\n')]
  ]
}

const workloads = mobileBudget ? mobileBudgetWorkloads() : defaultWorkloads
const results = []
for (const pipeline of mobileBudget ? ['mobile'] : ['chat', 'mobile', 'review']) {
  const before = implementations.before[pipeline]
  const after = implementations.after[pipeline]
  for (const [label, count, original, modified] of workloads) {
    const files = Array.from({ length: count }, (_, index) => [
      original.replaceAll('input[', `input${index}[`),
      modified.replaceAll('input[', `input${index}[`)
    ])
    const expected = files.map(([oldText, newText]) => before(oldText, newText))
    for (const [index, file] of files.entries()) {
      assert.ok(expected[index])
      assert.deepStrictEqual(after(...file), expected[index])
    }
    const samples = { before: [], after: [] }
    for (const pair of schedule) {
      for (const arm of pair) {
        const run = implementations[arm][pipeline]
        const start = performance.now()
        const output = files.map(([oldText, newText]) => run(oldText, newText))
        samples[arm].push(performance.now() - start)
        assert.deepStrictEqual(output, expected)
      }
    }
    const beforeMs = medianBenchmarkSamples(samples.before)
    const afterMs = medianBenchmarkSamples(samples.after)
    results.push({
      pipeline,
      label,
      count,
      beforeMs: beforeMs.toFixed(3),
      afterMs: afterMs.toFixed(3),
      speedup: (beforeMs / afterMs).toFixed(2)
    })
  }
}
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, batch medians`
)
console.table(results)

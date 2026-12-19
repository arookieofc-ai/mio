import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { medianBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import {
  baselineTypeScriptSource,
  resolveBenchmarkCommit,
  runBenchmarkGit
} from '../measurement/pinned-benchmark-source.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const commit = resolveBenchmarkCommit(root, process.argv[2] ?? 'HEAD')
const schedule = buildCounterbalancedSchedule(Number(process.argv[3] ?? 8), 'before', 'after')
const scan = process.argv[4] === 'scan'
const legacy = process.argv[4] === 'legacy'
const tab = process.argv[4] === 'tab'

const inventoryRpc = {
  name: 'legacy-inventory-rpc',
  setup(builder) {
    builder.onLoad({ filter: /runtime-rpc-call\.ts$/ }, () => ({
      contents: `
        let inventory
        export function setInventory(value) { inventory = value }
        export async function callRuntimeRpc(target, method) {
          if (method !== 'files.list') throw new Error(method)
          return inventory
        }`
    }))
  }
}

async function load(ref) {
  const bundle = await build({
    stdin: {
      resolveDir: root,
      contents: `
        export * from './src/shared/quick-open/quick-open-path-search'
        export { withFolderPaths } from './src/shared/quick-open/quick-open-folder-paths'
        export { rankQuickOpenFilesWithHistory } from './src/renderer/src/components/file-actions/quick-open/quick-open-history-ranking'
        ${tab ? `export { findExistingFileMatches } from './src/renderer/src/components/tab-bar/create-entry/tab-create-entry-file-matches'` : ''}
        ${
          legacy
            ? `
          export { searchLegacyQuickOpenInventory, clearLegacyQuickOpenInventoryCacheForTests }
            from './src/renderer/src/runtime/files/search/runtime-legacy-quick-open-inventory'
          export { setInventory } from './src/renderer/src/runtime/rpc/calls/runtime-rpc-call'
        `
            : ''
        }
        ${
          scan
            ? `
          export { RipgrepFilenameDecoder } from './src/shared/ripgrep/ripgrep-filename-decoder'
          export { quickOpenListingPathFilter } from './src/shared/quick-open/quick-open-listing-path-filter'
          export * as filter from './src/shared/quick-open/quick-open-filter'
          export { getQuickOpenRgOutputMode } from './src/shared/quick-open/quick-open-ripgrep-output-mode'
          export { FILE_INVENTORY_MAX_PATH_BYTES } from './src/shared/file-listing/file-inventory-budget'
          export { isUtf8ByteLengthWithinLimit } from './src/shared/text/utf8-byte-limits'
          export { readListingFilenameChunk } from './src/main/ipc/filesystem/search/filesystem-listing-filenames'
        `
            : ''
        }
      `
    },
    bundle: true,
    platform: 'node',
    conditions: ['mio-source'],
    format: 'esm',
    write: false,
    plugins: [
      ...(legacy ? [inventoryRpc] : []),
      ...(ref ? [baselineTypeScriptSource(root, ref)] : [])
    ]
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}#${ref ?? 'current'}`
  )
}

function readPaths(folder) {
  const result = runBenchmarkGit(root, [
    '-c',
    'core.quotePath=false',
    'ls-tree',
    '-r',
    '--name-only',
    '-z',
    commit,
    '--',
    folder
  ])
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.outputTruncated, false)
  return result.stdout.split('\0').filter(Boolean)
}

const implementations = { before: await load(commit), after: await load() }
const paths = ['src/renderer/src/components', 'src/main', 'src/shared', 'mobile/src'].flatMap(
  readPaths
)
const desktopPaths = paths.slice(0, 20_000)
const history = [...desktopPaths.filter((_, index) => index % 803 === 0), 'missing.ts']

function stream(api, files, query, limit = 50) {
  const ranker = new api.QuickOpenPathRanker(query, limit)
  for (const path of files) {
    ranker.consider(path)
  }
  return ranker.result()
}

function scanPaths(api, chunks, query) {
  const ranker = new api.QuickOpenPathRanker(query, 50)
  const decoder = new api.RipgrepFilenameDecoder()
  const include = api.quickOpenListingPathFilter([])
  const normalize =
    api.filter.createQuickOpenRgNormalizer?.(root) ??
    ((line) =>
      api.filter.normalizeQuickOpenRgLine(line, api.getQuickOpenRgOutputMode(line, line, root)))
  const visit = (line) => {
    if (!api.isUtf8ByteLengthWithinLimit(line, api.FILE_INVENTORY_MAX_PATH_BYTES)) {
      return true
    }
    const path = normalize(line, line)
    if (path !== null && include(path)) {
      ranker.consider(path)
    }
    return false
  }
  for (const chunk of chunks) {
    assert.equal(api.readListingFilenameChunk(decoder.decode(chunk), false, visit), false)
  }
  const finalPath = decoder.finish()
  if (finalPath) {
    assert.equal(visit(finalPath), false)
  }
  return ranker.result()
}

function createMobileHost(api) {
  if (typeof api.createQuickOpenInventoryRanker !== 'function') {
    return (query, files, limit = 16) => stream(api, files, query, limit)
  }
  const rankInventory = api.createQuickOpenInventoryRanker()
  return (query, files, limit = 16) => rankInventory(query, files, limit)
}

const rankInventory = createMobileHost(implementations.after)

function checkQueries(files, queries) {
  const { before, after } = implementations
  const original = before.prepareQuickOpenFiles(files)
  const current = after.prepareQuickOpenFiles(files)
  for (const query of queries) {
    for (const limit of [0, 1, 16, 50, files.length]) {
      if (tab) {
        const expected = before.findExistingFileMatches(query, original, limit)
        const matches = after.findExistingFileMatches(query, current, limit)
        assert.deepStrictEqual(matches, expected)
        if (matches.length) {
          matches[0].relativePath = 'changed'
          matches.pop()
        }
        assert.deepStrictEqual(after.findExistingFileMatches(query, current, limit), expected)
        continue
      }
      const expected = before.rankQuickOpenFiles(query, original, limit)
      assert.deepStrictEqual(after.rankQuickOpenFiles(query, current, limit), expected)
      const ranked = stream(before, files, query, limit)
      assert.deepStrictEqual(stream(after, files, query, limit), ranked)
      assert.deepStrictEqual(rankInventory(query, files, limit), ranked)
    }
  }
}

checkQueries(
  [
    '',
    'foo/',
    'foo_bar',
    'fooBar',
    'fooBar',
    'foo bar',
    'FOOBar',
    'FoooBar',
    'FooBazBar',
    'C:\\src\\foo-bar.js',
    '\\\\server\\share\\fooBar.ts',
    '文档/文档FooBar/',
    'cafe\u0301/InfoBar',
    'café/InfoBar',
    'A2.ts',
    'A02.ts',
    'İA2Bar',
    '🙂/J\u030cFooBar',
    'a/b_c/abC',
    'aBCd',
    'foo-'
  ],
  [
    '',
    'a',
    'f',
    'fo',
    'foo',
    'foo-',
    'foo-b',
    'foo_bar',
    'Foo-Bar',
    'foo--b',
    'foo_bar foo',
    'FOO bar',
    ' 文档 ',
    '文档/foo_',
    'café',
    'Cafe\u0301',
    'a_2',
    'a-b-c',
    'a_b',
    'a_bc',
    'i\u0307a2-bar',
    '🙂/ǰfoo_bar',
    'foo/',
    'C:\\src',
    '\\\\server',
    '-',
    '_',
    'b'.repeat(2049)
  ]
)

const variants = ['a', 'B', 'AB', '_', '-', ' ', 'é', 'e\u0301', 'İ', '2', '/', '\\', '🙂', '文']
let seed = 0x5eed
function token() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return variants[(seed >>> 8) % variants.length]
}
const generated = Array.from({ length: 180 }, () => Array.from({ length: 20 }, token).join(''))
const prefixes = Array.from({ length: 60 }, () => {
  const word = ['a', '-', token(), token(), token(), token()]
  return word.map((_, index) => word.slice(0, index + 1).join(''))
})
checkQueries(generated, prefixes.flat())
const subset = generated.slice(0, 100)
for (const files of [generated, subset, [], generated, generated.toReversed(), subset]) {
  const expected = stream(implementations.before, files, 'a', 16)
  const result = rankInventory('a', files, 16)
  assert.deepStrictEqual(result, expected)
  result.paths.pop()
  assert.deepStrictEqual(rankInventory('a', files, 16), expected)
}
const prepared = implementations.after.getPreparedQuickOpenFiles(generated)
const first = implementations.after.rankQuickOpenFiles('a', prepared)
assert.ok(first.length)
first[0].score = Infinity
first.reverse()
assert.deepStrictEqual(
  implementations.after.rankQuickOpenFiles('a', prepared),
  implementations.before.rankQuickOpenFiles(
    'a',
    implementations.before.prepareQuickOpenFiles(generated)
  )
)

const typing = Array.from('worktree-list', (_, index) => 'worktree-list'.slice(0, index + 1))
const editing = [...typing.slice(0, 9).toReversed(), ...typing.slice(1, 9)]
const correcting = [
  ...typing.slice(0, 10),
  'worktree-',
  'worktree-s',
  'worktree-so',
  'worktree-sort'
]
const mixed = ['w', 'main', 'shared', 't s', 'chat', 'test', 'src/work', 'abcxyz']
const separated = ['worktree-list', 'quick_open', 'app_shell', 'native-chat', 'get-file', 'foo_bar']

function legacyInventory(size) {
  const files = paths.slice(0, size).map((relativePath) => ({
    relativePath,
    basename: relativePath.slice(relativePath.lastIndexOf('/') + 1),
    kind: 'text'
  }))
  return { worktree: 'repo', rootPath: '/repo', files, totalCount: files.length, truncated: false }
}

async function prepareLegacy(api, inventory, label, queries) {
  api.clearLegacyQuickOpenInventoryCacheForTests()
  api.setInventory(inventory)
  async function search(batch) {
    const output = []
    for (const query of batch) {
      output.push(
        await api.searchLegacyQuickOpenInventory({
          target: { kind: 'environment', environmentId: 'remote' },
          worktreeSelector: 'repo',
          limit: 32,
          query,
          excludePaths: [
            '/repo/src/renderer/src/components/file-actions/',
            '/repo/src/main/ipc/extension'
          ]
        })
      )
    }
    return output
  }
  if (label === 'backspace and retype') {
    await search(typing.slice(0, 10))
  }
  return () => search(queries)
}

const workloads = tab
  ? [
      ['tab', 'cold', ['w']],
      ['tab', 'typing', typing],
      ['tab', 'backspace and retype', editing],
      ['tab', 'correct a word', correcting],
      ['tab', 'switch terms', mixed],
      ['tab', 'separators', separated],
      ['tab', 'exact paths', desktopPaths.filter((_, index) => index % 2500 === 0)]
    ]
  : legacy
    ? [5000, desktopPaths.length, paths.length].flatMap((size) => [
        [size, 'cold', ['worktree']],
        [size, 'typing', typing],
        [size, 'switch terms', mixed],
        [size, 'backspace and retype', editing]
      ])
    : scan
      ? [
          ['scan', 'switch terms', mixed],
          ['scan', 'separators', separated]
        ]
      : [
          ['desktop', 'open', ['']],
          ['desktop', 'typing', typing],
          ['desktop', 'backspace and retype', editing],
          ['desktop', 'correct a word', correcting],
          ['desktop', 'switch terms', mixed],
          ['desktop', 'separators', separated],
          ['mobile', 'typing', typing],
          ['mobile', 'separators', separated],
          ['mobile host', 'typing', typing],
          ['mobile host', 'backspace and retype', editing],
          ['mobile host', 'correct a word', correcting],
          ['mobile host', 'switch terms', mixed],
          ['mobile host', 'separators', separated],
          ['stream', 'empty', ['']],
          ['stream', 'switch terms', mixed],
          ['stream', 'separators', separated]
        ]
const results = []
const encoded = scan ? Buffer.from(paths.map((path) => `./${path}\0`).join('')) : null
const chunks = []
if (encoded) {
  const size = 64 * 1024
  for (let start = 0; start < encoded.length; start += size) {
    chunks.push(encoded.subarray(start, start + size))
  }
}
for (const [pipeline, label, queries] of workloads) {
  const listing = legacy ? legacyInventory(pipeline) : null
  function prepare(api) {
    if (listing) {
      return prepareLegacy(api, listing, label, queries)
    }
    if (pipeline === 'scan') {
      return () => queries.map((query) => scanPaths(api, chunks, query))
    }
    if (pipeline === 'stream') {
      return () => queries.map((query) => stream(api, paths, query))
    }
    const inventory = desktopPaths.slice()
    if (pipeline === 'mobile host') {
      const search = createMobileHost(api)
      if (label === 'backspace and retype') {
        for (const query of typing.slice(0, 10)) {
          search(query, inventory)
        }
      }
      return () => queries.map((query) => search(query, inventory))
    }
    api.getPreparedQuickOpenFiles(paths.slice(-1024))
    if (tab) {
      const search = (query) =>
        api.findExistingFileMatches(query, api.getPreparedQuickOpenFiles(inventory), 4)
      if (label !== 'cold') {
        api.getPreparedQuickOpenFiles(inventory)
      }
      if (label === 'backspace and retype') {
        typing.slice(0, 10).forEach(search)
      }
      return () => queries.map(search)
    }
    const folders = pipeline === 'mobile' ? api.withFolderPaths(inventory) : undefined
    if (pipeline === 'desktop' && label !== 'open') {
      api.rankQuickOpenFilesWithHistory('', inventory, history)
    }
    if (label === 'backspace and retype') {
      for (const query of typing.slice(0, 10)) {
        api.rankQuickOpenFilesWithHistory(query, inventory, history)
      }
    }
    return () =>
      queries.map((query) => {
        if (folders) {
          return api.rankQuickOpenFiles(query, api.getPreparedQuickOpenFiles(folders), 16)
        }
        return api.rankQuickOpenFilesWithHistory(query, inventory, history)
      })
  }
  const runBaseline = await prepare(implementations.before)
  const expected = await runBaseline()
  const runCurrent = await prepare(implementations.after)
  assert.deepStrictEqual(await runCurrent(), expected)
  const samples = { before: [], after: [] }
  for (const pair of schedule) {
    for (const arm of pair) {
      const run = await prepare(implementations[arm])
      const start = performance.now()
      const output = legacy ? await run() : run()
      samples[arm].push(performance.now() - start)
      assert.deepStrictEqual(output, expected)
    }
  }
  const beforeMs = medianBenchmarkSamples(samples.before)
  const afterMs = medianBenchmarkSamples(samples.after)
  results.push({
    ...(legacy ? { paths: pipeline } : { pipeline }),
    label,
    queries: queries.length,
    beforeMs: beforeMs.toFixed(3),
    afterMs: afterMs.toFixed(3),
    speedup: (beforeMs / afterMs).toFixed(2)
  })
}
console.log(
  `${commit} vs working tree, ${process.version}, ${schedule.length} pairs, batch medians`
)
console.log(`${desktopPaths.length} desktop / ${paths.length} streamed paths`)
if (scan) {
  console.log(
    'Replay NUL-delimited ripgrep output through decoding, filtering and ranking. No disk I/O.'
  )
}
if (tab) {
  console.log('New tab file matches, four results. Only cold includes preparing the listing.')
}
if (legacy) {
  for (const api of Object.values(implementations)) {
    api.clearLegacyQuickOpenInventoryCacheForTests()
  }
  console.log('Legacy files.list replay including decoding, filtering and ranking. No network I/O.')
}
console.table(results)

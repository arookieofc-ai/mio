import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { flattenCatalogEntries as flattenCatalog } from '../catalog-validation/flatten-catalog-entries.mjs'
import { collectSourceFiles } from '../catalog-validation/verify-localization-catalog.mjs'

const EN_CATALOG_PATH = path.join('src', 'renderer', 'src', 'i18n', 'locales', 'en.json')
const MOBILE_EN_CATALOG_PATH = path.join('mobile', 'src', 'i18n', 'locales', 'en.json')
const KO_OVERRIDES_PATH = path.join(
  'config',
  'scripts',
  'locale-catalog',
  'locale-ko-key-overrides.json'
)
const PLACEHOLDER_RE = /\{\{[^}]+\}\}/g
// Extraction misses keys held in data structures or passed as variables, so any literal naming a key keeps it.
// Scoped to src/ so only changes that trigger this check can change its verdict.
const KEY_LITERAL_SCAN_ROOT = 'src'
const KEY_LITERAL_RE = /['"`]([A-Za-z][\w-]*(?:\.[\w-]+)+)['"`]/g
const DYNAMIC_KEY_HEAD_RE =
  /\b(?:t|translate\w*)\(\s*(?:`([A-Za-z][\w-]*\.[\w.-]*)\$\{|['"]([A-Za-z][\w-]*\.[\w.-]*)['"]\s*\+)/g
// i18next resolves `key_one` etc. from the base key at runtime.
const PLURAL_SUFFIXES = ['zero', 'one', 'two', 'few', 'many', 'other']
const PLURAL_SUFFIX_RE = new RegExp(`_(?:${PLURAL_SUFFIXES.join('|')})$`)

function placeholders(value) {
  return [...(value.match(PLACEHOLDER_RE) ?? [])].sort().join('|')
}

// Plural extraction splits every count-bearing key; one that only fills {{count}} stays singular in en.json.
function collapseCountOnlyKeys(extracted, english) {
  for (const [key, value] of extracted) {
    // Plural extraction fills a non-literal default with the dotted base key; treat it as dynamic like other calls.
    const base = key.replace(PLURAL_SUFFIX_RE, '')
    if (base !== key && base.includes('.') && value === base) {
      extracted.set(key, '')
    }
  }
  for (const [key, value] of extracted) {
    const base = key.endsWith('_other') ? key.slice(0, -'_other'.length) : null
    // A suffixed key with count (x_one_other) is a pre-native plural call; keep it reported.
    if (
      base &&
      !PLURAL_SUFFIX_RE.test(base) &&
      !english.has(key) &&
      english.has(base) &&
      extracted.get(`${base}_one`) === value
    ) {
      extracted.delete(key)
      extracted.delete(`${base}_one`)
      extracted.set(base, value)
    }
  }
  return extracted
}

export function compareExtraction(extractedCatalog, englishCatalog) {
  const english = flattenCatalog(englishCatalog)
  const extracted = collapseCountOnlyKeys(flattenCatalog(extractedCatalog), english)
  const dynamicDefaults = [...extracted.entries()]
    .filter(([, value]) => value.length === 0)
    .map(([key]) => key)
  const missingFromEnglish = [...extracted.keys()].filter((key) => !english.has(key))
  const orphans = [...english.keys()].filter((key) => !extracted.has(key))
  const fallbackDrift = []
  const placeholderMismatches = []

  for (const [key, extractedValue] of extracted) {
    const englishValue = english.get(key)
    if (
      extractedValue.length === 0 ||
      englishValue === undefined ||
      englishValue === extractedValue
    ) {
      continue
    }
    fallbackDrift.push(key)
    if (placeholders(extractedValue) !== placeholders(englishValue)) {
      placeholderMismatches.push(key)
    }
  }

  return {
    extracted,
    english,
    dynamicDefaults,
    missingFromEnglish,
    orphans,
    fallbackDrift,
    placeholderMismatches
  }
}

export function collectKeyLiterals(sourceText, evidence) {
  for (const match of sourceText.matchAll(KEY_LITERAL_RE)) {
    evidence.literals.add(match[1])
  }
  for (const match of sourceText.matchAll(DYNAMIC_KEY_HEAD_RE)) {
    evidence.dynamicPrefixes.add(match[1] ?? match[2])
  }
  return evidence
}

async function collectSourceKeyEvidence(root) {
  const evidence = { literals: new Set(), dynamicPrefixes: new Set() }
  const files = await collectSourceFiles(root, path.join(root, KEY_LITERAL_SCAN_ROOT))
  const batchSize = 16
  for (let start = 0; start < files.length; start += batchSize) {
    const batch = files.slice(start, start + batchSize)
    const sources = await Promise.all(batch.map((file) => fs.readFile(file, 'utf8')))
    for (const source of sources) {
      collectKeyLiterals(source, evidence)
    }
  }
  return evidence
}

export function findUnreferencedKeys(orphans, extracted, { literals, dynamicPrefixes }) {
  const isNamed = (key) =>
    extracted.has(key) ||
    literals.has(key) ||
    [...dynamicPrefixes].some((prefix) => key.startsWith(prefix))
  return orphans.filter((key) => {
    if (isNamed(key)) {
      return false
    }
    const base = key.replace(PLURAL_SUFFIX_RE, '')
    return base === key || !isNamed(base)
  })
}

function catalogIncludesKey(catalog, key) {
  return (
    catalog.has(key) ||
    catalog.has(key.replace(PLURAL_SUFFIX_RE, '')) ||
    PLURAL_SUFFIXES.some((suffix) => catalog.has(`${key}_${suffix}`))
  )
}

export async function pruneStaleKoreanKeyOverrides(root, english, fix = false) {
  const overridesPath = path.join(root, KO_OVERRIDES_PATH)
  const [overrides, mobileEnglishCatalog] = await Promise.all([
    fs.readFile(overridesPath, 'utf8').then(JSON.parse),
    fs.readFile(path.join(root, MOBILE_EN_CATALOG_PATH), 'utf8').then(JSON.parse)
  ])
  const mobileEnglish = flattenCatalog(mobileEnglishCatalog)
  const explicit = overrides.overrides ?? overrides
  const staleDerived = (overrides.derivedKeys ?? []).filter(
    (key) => !catalogIncludesKey(english, key) && !catalogIncludesKey(mobileEnglish, key)
  )
  const staleExplicit = Object.keys(explicit).filter(
    (key) => !catalogIncludesKey(english, key) && !catalogIncludesKey(mobileEnglish, key)
  )
  const stale = [...staleDerived, ...staleExplicit]
  if (fix && stale.length > 0) {
    if (overrides.derivedKeys) {
      overrides.derivedKeys = overrides.derivedKeys.filter((key) => !staleDerived.includes(key))
    }
    for (const key of staleExplicit) {
      delete explicit[key]
    }
    await fs.writeFile(overridesPath, `${JSON.stringify(overrides, null, 2)}\n`, 'utf8')
    console.log(`Removed ${stale.length} stale Korean key overrides.`)
  }
  return stale
}

export async function deduplicateKoreanKeyOverrides(root, english) {
  const overridesPath = path.join(root, KO_OVERRIDES_PATH)
  const relativePaths = [
    'src/renderer/src/i18n/locales/ko.json',
    'mobile/src/i18n/locales/ko.json',
    'mobile/src/i18n/locales/en.json'
  ]
  const [overrides, desktopKorean, mobileKorean, mobileEnglishCatalog] = await Promise.all([
    fs.readFile(overridesPath, 'utf8').then(JSON.parse),
    ...relativePaths.map((filePath) =>
      fs.readFile(path.join(root, filePath), 'utf8').then(JSON.parse)
    )
  ])
  const koreanCatalogs = [desktopKorean, mobileKorean].map((catalog) => flattenCatalog(catalog))
  const englishCatalogs = [english, flattenCatalog(mobileEnglishCatalog)]
  const explicit = overrides.overrides ?? overrides
  const derived = []
  for (const [key, entry] of Object.entries(explicit)) {
    const localized = koreanCatalogs.map((catalog) => catalog.get(key))
    const existing = localized.filter((value) => typeof value === 'string')
    const fallback = englishCatalogs.map((catalog) => catalog.get(key))
    const englishValues = fallback.filter((value) => typeof value === 'string')
    if (
      (existing.length > 0 && existing.every((value) => value === entry.ko)) ||
      (existing.length === 0 &&
        englishValues.length > 0 &&
        englishValues.every((value) => value === entry.ko))
    ) {
      derived.push(key)
      delete explicit[key]
    }
  }
  if (derived.length > 0) {
    const next = {
      derivedKeys: [...new Set([...(overrides.derivedKeys ?? []), ...derived])],
      overrides: explicit
    }
    await fs.writeFile(overridesPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    console.log(`Derived ${derived.length} Korean key overrides from existing catalogs.`)
  }
  return derived
}

function printKeys(label, keys) {
  if (keys.length === 0) {
    return
  }
  console.error(`${label}:`)
  for (const key of keys.slice(0, 20)) {
    console.error(`  ${key}`)
  }
  if (keys.length > 20) {
    console.error(`  ...and ${keys.length - 20} more`)
  }
}

function printFallbackDrift(keys, extracted, english) {
  console.error(
    'Inline defaults differ from en.json. The catalog value is what renders, so editing a fallback alone changes nothing.\n' +
      'Set the en.json value to the new copy and update every locale catalog to match, or move the new copy to a new key.'
  )
  for (const key of keys.slice(0, 20)) {
    console.error(`  ${key}`)
    console.error(`    en.json: ${JSON.stringify(english.get(key))}`)
    console.error(`    source:  ${JSON.stringify(extracted.get(key))}`)
  }
  if (keys.length > 20) {
    console.error(`  ...and ${keys.length - 20} more`)
  }
}

async function extractToTemporaryCatalog(root, tempDir) {
  const cliPath = path.join(root, 'node_modules', 'i18next-cli', 'dist', 'esm', 'cli.js')
  const outputPattern = path.join(tempDir, '{{language}}.json')
  // Treat extraction as check evidence, not another committed catalog feature authors must synchronize.
  const [
    { runProcess, runProcessSync },
    { describeProcessFailure },
    { resolvePinnedBunExecutable }
  ] = await Promise.all([
    import('@mio/process-host'),
    import('../../tool-invocation/process-failure-message.mjs'),
    import('../../tool-invocation/pinned-bun-executable.mjs')
  ])
  // Missing or unusable optional Bun keeps the existing parent runtime.
  const program = resolvePinnedBunExecutable(root, runProcessSync) ?? process.execPath
  const result = await runProcess({
    program,
    args: [cliPath, '--config', 'config/i18next.config.ts', 'extract', '--sync-primary', '--quiet'],
    cwd: root,
    env: {
      ...process.env,
      MIO_I18N_EXTRACTION_OUTPUT: outputPattern.split(path.sep).join('/')
    },
    timeoutMs: null,
    maxOutputBytes: 1024 * 1024
  })
  if (result.code !== 0 || result.signal || result.timedOut || result.outputTruncated) {
    throw new Error(`Localization extraction failed: ${describeProcessFailure(result)}`)
  }
  return JSON.parse(await fs.readFile(path.join(tempDir, 'en.json'), 'utf8'))
}

export async function main(root = process.cwd()) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mio-i18next-extraction-'))

  try {
    // Let the extractor finish writing before cleanup even if a source read fails.
    const results = await Promise.allSettled([
      extractToTemporaryCatalog(root, tempDir),
      fs.readFile(path.join(root, EN_CATALOG_PATH), 'utf8').then(JSON.parse),
      collectSourceKeyEvidence(root)
    ])
    const [extractedCatalog, englishCatalog, keyEvidence] = results.map((result) => {
      if (result.status === 'rejected') {
        throw result.reason
      }
      return result.value
    })
    const result = compareExtraction(extractedCatalog, englishCatalog)
    const unreferenced = findUnreferencedKeys(result.orphans, result.extracted, keyEvidence)

    console.log(
      `Extracted ${result.extracted.size} keys; ${result.dynamicDefaults.length} dynamic defaults are report-only, ${result.orphans.length} existing English entries are not statically referenced (${unreferenced.length} named nowhere in source), and ${result.fallbackDrift.length} inline defaults differ from en.json.`
    )

    let failed = false
    if (result.missingFromEnglish.length > 0 || result.placeholderMismatches.length > 0) {
      printKeys('Extracted keys missing from en.json', result.missingFromEnglish)
      printKeys('Extracted defaults with incompatible placeholders', result.placeholderMismatches)
      failed = true
    }
    if (result.fallbackDrift.length > 0) {
      printFallbackDrift(result.fallbackDrift, result.extracted, result.english)
      failed = true
    }
    if (unreferenced.length > 0) {
      printKeys(
        'Catalog keys no source references. Delete them from every locale catalog and config/scripts/locale-*-overrides.*, then run `pnpm sync:localization-runtime-catalog`',
        unreferenced
      )
      failed = true
    }
    const fix = process.argv.includes('--fix')
    const staleOverrides = await pruneStaleKoreanKeyOverrides(root, result.english, fix)
    if (fix) {
      await deduplicateKoreanKeyOverrides(root, result.english)
    }
    if (staleOverrides.length > 0 && !fix) {
      printKeys(
        'Stale Korean key overrides; run this check with --fix to remove them',
        staleOverrides
      )
      failed = true
    }

    return failed ? 1 : 0
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main())
}

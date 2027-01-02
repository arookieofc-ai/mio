import fs from 'node:fs'
import path from 'node:path'

// Load context-reviewed Korean key overrides from one JSON source to stay under module line cap.
const jsonPath = path.join(import.meta.dirname, 'locale-ko-key-overrides.json')
const repoRoot = path.resolve(import.meta.dirname, '../../..')
const localeCatalogPaths = [
  'src/renderer/src/i18n/locales/ko.json',
  'mobile/src/i18n/locales/ko.json'
]
const englishCatalogPaths = [
  'src/renderer/src/i18n/locales/en.json',
  'mobile/src/i18n/locales/en.json'
]

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`Failed to load ${path.basename(filePath)}: ${error.message}`)
  }
}

function catalogEntry(catalog, key) {
  return key.split('.').reduce((cursor, part) => cursor?.[part], catalog)
}

function consistentValue(catalogs, key) {
  const values = catalogs
    .map((catalog) => catalogEntry(catalog, key))
    .filter((value) => typeof value === 'string')
  if (values.some((value) => value !== values[0])) {
    throw new Error(`Conflicting Korean override sources for ${key}`)
  }
  return values[0]
}

const parsed = readJson(jsonPath)
const explicit = parsed.overrides ?? parsed
const derivedKeys = parsed.derivedKeys ?? []
// Bootstrap fixtures generate the catalogs after this module loads, so absent
// or unparseable catalogs contribute no derived entries instead of failing the import.
function readCatalog(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {}
    }
    if (error instanceof SyntaxError) {
      return {}
    }
    throw new Error(`Failed to load ${path.basename(filePath)}: ${error.message}`)
  }
}
const localeCatalogs = localeCatalogPaths.map((filePath) =>
  readCatalog(path.join(repoRoot, filePath))
)
const englishCatalogs = englishCatalogPaths.map((filePath) =>
  readCatalog(path.join(repoRoot, filePath))
)
const derived = derivedKeys.flatMap((key) => {
  const value = consistentValue(localeCatalogs, key) ?? consistentValue(englishCatalogs, key)
  return value === undefined ? [] : [[key, { ko: value }]]
})

export const KO_KEY_OVERRIDES = Object.fromEntries([...derived, ...Object.entries(explicit)])

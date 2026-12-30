import { readFile, writeFile } from 'node:fs/promises'
import { compareAppVersions } from '../../../../src/shared/app-lifecycle/identity/app-version.ts'

const recipe = new URL('./codex-niubash/package.mjs', import.meta.url)
const source = await readFile(recipe, 'utf8')
const asset = 'codex-package-x86_64-pc-windows-msvc.tar.gz'

async function github(path, raw = false) {
  const response = await fetch(`https://api.github.com/repos/openai/codex/${path}`, {
    headers: {
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      ...(process.env.GH_TOKEN && { Authorization: `Bearer ${process.env.GH_TOKEN}` })
    },
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) {
    throw new Error(`GitHub returned ${response.status} for ${path}`)
  }
  return raw ? response.text() : response.json()
}

function required(value, pattern, name) {
  const match = value?.match(pattern)
  if (!match) {
    throw new Error(`Missing or invalid Codex ${name}`)
  }
  return match[1]
}

const release = await github('releases/latest')
const version = required(release.tag_name, /^rust-v(\d+\.\d+\.\d+)$/, 'stable release tag')
const current = required(source, /^const VERSION = '(\d+\.\d+\.\d+)'$/m, 'version pin')
if (release.draft || release.prerelease || compareAppVersions(version, current) <= 0) {
  process.exit(0)
}

const digest = release.assets.find(({ name }) => name === asset)?.digest
const sha256 = required(digest, /^sha256:([a-f0-9]{64})$/, asset)
const commit = await github(`commits/${release.tag_name}`)
const revision = required(commit.sha, /^([a-f0-9]{40})$/, 'commit')
const cargo = await github(`contents/codex-rs/Cargo.toml?ref=${revision}`, true)
const pins = {
  VERSION: version,
  REVISION: revision,
  PACKAGE_SHA256: sha256,
  V8_VERSION: required(cargo, /^v8 = "=(\d+\.\d+\.\d+)"$/m, 'V8 version'),
  V8_REVISION: required(
    cargo,
    /^v8 = \{ git = "https:\/\/github\.com\/openai-oss-forks\/rusty_v8\.git", rev = "([a-f0-9]{40})" \}$/m,
    'V8 revision'
  )
}

let updated = source
for (const [key, value] of Object.entries(pins)) {
  const pattern = new RegExp(`^const ${key} = '[^']+'$`, 'm')
  if (!pattern.test(updated)) {
    throw new Error(`Missing ${key} in Codex Niubash recipe`)
  }
  updated = updated.replace(pattern, `const ${key} = '${value}'`)
}
await writeFile(recipe, updated)
console.log(version)

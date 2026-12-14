import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { DESKTOP_STABLE_TAG } from '../../config/scripts/release/versioning/release-tag-patterns.mjs'
import {
  DAEMON_PROTOCOL_SOURCE_PATH,
  parseDaemonProtocolFacts
} from '../../config/scripts/daemon-protocol/schema-facts/daemon-protocol-facts.mjs'

const directory = process.argv[2]
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)))
// Read the protocol from its single source: the publish job checks out the
// release commit but never runs sync-tauri-version.mjs, so tauri.conf.json may
// lag a protocol bump that landed in the same commit.
const { protocolVersion: daemonProtocolVersion } = parseDaemonProtocolFacts(
  readFileSync(new URL(`../../${DAEMON_PROTOCOL_SOURCE_PATH}`, import.meta.url), 'utf8')
)
const tag = process.argv[3] ?? `v${version}`
if (!DESKTOP_STABLE_TAG.test(tag) || tag.slice(1) !== version) {
  throw new Error(`Update tag ${tag} must match package.json version ${version}`)
}
const suffixes = {
  'windows-x86_64': '-setup.exe',
  'darwin-aarch64': '.app.tar.gz',
  'linux-x86_64': '.AppImage'
}
const platforms = {}
for (const target of readdirSync(directory, { withFileTypes: true })) {
  if (!target.isDirectory()) {
    continue
  }
  const suffix = suffixes[target.name]
  if (!suffix) {
    throw new Error(`Unsupported updater platform: ${target.name}`)
  }
  const root = join(directory, target.name)
  const files = readdirSync(root, { encoding: 'utf8', recursive: true }).filter((name) =>
    name.endsWith(suffix)
  )
  if (files.length !== 1) {
    throw new Error(`Expected one ${suffix} for ${target.name}`)
  }
  const artifact = files[0]
  const signature = readFileSync(join(root, `${artifact}.sig`), 'utf8').trim()
  if (!signature) {
    throw new Error(`Missing update signature for ${artifact}`)
  }
  platforms[target.name] = {
    signature,
    url: `https://github.com/${process.env.GITHUB_REPOSITORY || 'arookieofc-ai/mio'}/releases/download/${tag}/${encodeURIComponent(
      basename(artifact)
    )}`
  }
}
if (!Object.keys(platforms).length) {
  throw new Error('No signed update packages')
}
writeFileSync(
  join(directory, 'latest.json'),
  `${JSON.stringify(
    // daemonProtocolVersion lets the updater refuse builds with an older daemon protocol.
    { version, pub_date: new Date().toISOString(), daemonProtocolVersion, platforms },
    null,
    2
  )}\n`
)

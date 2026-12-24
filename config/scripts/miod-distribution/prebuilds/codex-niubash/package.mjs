import { createHash } from 'node:crypto'
import {
  cp,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { runProcess } from '@mio/process-host'
import * as tar from 'tar'
import { CODEX_NIUBASH_BUNDLE } from '../../../../../src/shared/agent-launch/startup/codex-niubash-bundle.ts'
import { sha256File } from '../../../node-runtime/archive-identity/update-node-runtime-pin.mjs'
import { describeProcessFailure } from '../../../tool-invocation/process-failure-message.mjs'
import { isDirectInvocation } from '../../../tool-invocation/script-entry-detection.mjs'
import { fetchPinnedFile } from '../pinned-node-downloads.mjs'

const VERSION = '0.180.0'
const REVISION = 'cc8ab2ea5654c15673ca3095fee461c88429a0c3'
const V8_REVISION = '90a65f887a0c0f048f3784afbcb320b373c8a2e0'
const V8_VERSION = '152.2.0'
const TARGET = 'x86_64-pc-windows-msvc'
const PACKAGE_SHA256 = 'd2a45511115ca306fe7827d55e202af3ac25a200962a6ac4cdbb35a621dcfa8b'
const PATCH = join(import.meta.dirname, 'shell.patch')
const root = resolve(import.meta.dirname, '../../../../..')
const cache = join(root, '.cache', CODEX_NIUBASH_BUNDLE)
const bundleManifest = 'mio-build.json'
export const CODEX_NIUBASH_ARCHIVE_NAME = 'codex-niubash-win32-x64.tar.gz'
const patchedExecutables = ['codex.exe', 'codex-exec-server.exe']
const requiredFiles = [
  ...patchedExecutables.map((name) => `bin/${name}`),
  'bin/codex-code-mode-host.exe',
  'codex-package.json',
  'codex-path/rg.exe',
  'codex-resources/codex-command-runner.exe',
  'codex-resources/codex-windows-sandbox-setup.exe',
  'LICENSE',
  'NOTICE'
]

async function command(program, args, cwd, options = {}) {
  const result = await runProcess(
    {
      program,
      args,
      cwd,
      ...options,
      timeoutMs: options.timeoutMs ?? 240_000
    },
    'tail'
  )
  if (result.code !== 0 || result.timedOut) {
    throw new Error(`${program} ${args[0]} failed: ${describeProcessFailure(result)}`)
  }
  return result.stdout.trim()
}

async function checkout(url, revision, directory) {
  await mkdir(directory)
  await command('git', ['init', '--quiet'], directory)
  await command('git', ['fetch', '--quiet', '--depth=1', url, revision], directory)
  await command(
    'git',
    ['-c', 'core.autocrlf=false', 'checkout', '--quiet', '--detach', 'FETCH_HEAD'],
    directory
  )
  if ((await command('git', ['rev-parse', 'HEAD'], directory)) !== revision) {
    throw new Error(`Unexpected source commit for ${url}`)
  }
}

function pinnedAssetHash(manifest, path) {
  const name = basename(path)
  for (const line of manifest.split(/\r?\n/)) {
    const match = line.match(/^([a-f0-9]{64}) [ *](.+)$/)
    if (match?.[2] === name) {
      return match[1]
    }
  }
  throw new Error(`No pinned checksum for ${name}`)
}

async function v8Inputs(source) {
  const suffix = `ptrcomp_sandbox_release_${TARGET}`
  const manifest = `rusty_v8_${suffix}.sha256`
  const baseUrl = `https://github.com/openai/codex/releases/download/rusty-v8-v${V8_VERSION}`
  const knownHashes = await readFile(
    join(
      source,
      'third_party/v8',
      `rusty_v8_${V8_VERSION.replaceAll('.', '_')}_release_manifests.sha256`
    ),
    'utf8'
  )
  const fetchAsset = (name, pins) =>
    fetchPinnedFile({
      url: `${baseUrl}/${name}`,
      destination: join(cache, 'downloads', name),
      sha256: pinnedAssetHash(pins, name)
    })
  const checksums = await readFile(await fetchAsset(manifest, knownHashes), 'utf8')
  const [archive, binding] = await Promise.all([
    fetchAsset(`rusty_v8_${suffix}.lib.gz`, checksums),
    fetchAsset(`src_binding_${suffix}.rs`, checksums)
  ])
  return { RUSTY_V8_ARCHIVE: archive, RUSTY_V8_SRC_BINDING_PATH: binding }
}

async function pointCargoToPinnedV8(cargoDir) {
  // The verified prebuilt V8 library needs the pinned Rust sources, not the Chromium submodules.
  const spec = `git = "https://github.com/openai-oss-forks/rusty_v8.git", rev = "${V8_REVISION}"`
  const manifest = join(cargoDir, 'Cargo.toml')
  const manifestText = await readFile(manifest, 'utf8')
  const lock = join(cargoDir, 'Cargo.lock')
  const lockText = await readFile(lock, 'utf8')
  const lockSpec = `source = "git+https://github.com/openai-oss-forks/rusty_v8.git?rev=${V8_REVISION}#${V8_REVISION}"\n`
  if (!manifestText.includes(spec) || !lockText.includes(lockSpec)) {
    throw new Error('Codex V8 source no longer matches the release pin')
  }
  await writeFile(manifest, manifestText.replace(spec, 'path = "../../v8"'))
  // Codex's release tag updates workspace versions from 0.0.0; retain the exact external locks.
  const packages = lockText.replace(lockSpec, '').split('\n[[package]]\n')
  await writeFile(
    lock,
    packages
      .map((entry) =>
        entry.includes('\nsource = ')
          ? entry
          : entry.replace('\nversion = "0.0.0"\n', `\nversion = "${VERSION}"\n`)
      )
      .join('\n[[package]]\n')
  )
}

async function buildPatchedExecutables(scratch) {
  const source = join(scratch, 'codex')
  const v8 = join(scratch, 'v8')
  await checkout('https://github.com/openai/codex.git', REVISION, source)
  await command('git', ['apply', '--check', PATCH], source)
  await command('git', ['apply', PATCH], source)
  const [v8Env] = await Promise.all([
    v8Inputs(source),
    checkout('https://github.com/openai-oss-forks/rusty_v8.git', V8_REVISION, v8)
  ])
  const cargoDir = join(source, 'codex-rs')
  await pointCargoToPinnedV8(cargoDir)
  const targetDir = join(scratch, 'target')
  await command(
    'cargo',
    [
      'build',
      '--locked',
      '--release',
      '--target',
      TARGET,
      '--bin',
      'codex',
      '--bin',
      'codex-exec-server'
    ],
    cargoDir,
    {
      env: {
        ...process.env,
        ...v8Env,
        CARGO_TARGET_DIR: targetDir,
        CARGO_PROFILE_RELEASE_DEBUG: '0',
        CARGO_PROFILE_RELEASE_LTO: 'false',
        CARGO_PROFILE_RELEASE_OPT_LEVEL: '2'
      },
      timeoutMs: 90 * 60_000,
      onStderr: (chunk) => process.stderr.write(chunk)
    }
  )
  return { source, built: join(targetDir, TARGET, 'release') }
}

async function filesInBundle(directory) {
  return await Promise.all(requiredFiles.map((file) => stat(join(directory, file))))
    .then((files) => files.every((file) => file.isFile() && file.size > 0))
    .catch(() => false)
}

async function cachedBundle(directory, fingerprint) {
  const receipt = await readFile(join(directory, bundleManifest), 'utf8')
    .then(JSON.parse)
    .catch(() => null)
  if (receipt?.fingerprint !== fingerprint || !(await filesInBundle(directory))) {
    return false
  }
  return (
    await Promise.all(
      patchedExecutables.map(
        async (name) => receipt.sha256?.[name] === (await sha256File(join(directory, 'bin', name)))
      )
    )
  ).every(Boolean)
}

export async function codexNiubashFingerprint() {
  return createHash('sha256')
    .update(await readFile(import.meta.filename))
    .update(await readFile(PATCH))
    .digest('hex')
}

export async function verifyCodexNiubashBundle() {
  const fingerprint = await codexNiubashFingerprint()
  const directory = join(cache, 'bundles', fingerprint)
  return (await cachedBundle(directory, fingerprint)) ? directory : null
}

export async function prepareCodexNiubashBundle() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    return null
  }
  const fingerprint = await codexNiubashFingerprint()
  const directory = join(cache, 'bundles', fingerprint)
  if (await cachedBundle(directory, fingerprint)) {
    return directory
  }
  await mkdir(join(cache, 'bundles'), { recursive: true })
  const scratch = await mkdtemp(join(tmpdir(), 'mio-codex-'))
  const staging = await mkdtemp(join(cache, 'bundles', '.stage-'))
  try {
    const asset = `codex-package-${TARGET}.tar.gz`
    const archive = await fetchPinnedFile({
      url: `https://github.com/openai/codex/releases/download/rust-v${VERSION}/${asset}`,
      destination: join(cache, 'downloads', asset),
      sha256: PACKAGE_SHA256
    })
    const { source, built } = await buildPatchedExecutables(scratch)
    await tar.x({ file: archive, cwd: staging, strict: true })
    for (const notice of ['LICENSE', 'NOTICE']) {
      await copyFile(join(source, notice), join(staging, notice))
    }
    for (const name of patchedExecutables) {
      await copyFile(join(built, name), join(staging, 'bin', name))
    }
    if (!(await filesInBundle(staging))) {
      throw new Error('Incomplete Codex Niubash runtime bundle')
    }
    const version = await command(join(staging, 'bin', 'codex.exe'), ['--version'], staging)
    if (version !== `codex-cli ${VERSION}`) {
      throw new Error(`Unexpected bundled Codex version: ${version}`)
    }
    const sha256 = Object.fromEntries(
      await Promise.all(
        patchedExecutables.map(async (name) => [name, await sha256File(join(staging, 'bin', name))])
      )
    )
    await writeFile(
      join(staging, bundleManifest),
      `${JSON.stringify({ fingerprint, version: VERSION, revision: REVISION, sha256 })}\n`
    )
    await rm(directory, { force: true, recursive: true })
    await rename(staging, directory)
    return directory
  } finally {
    await rm(staging, { force: true, recursive: true, maxRetries: 5 })
    await rm(scratch, { force: true, recursive: true, maxRetries: 5 })
  }
}

export async function packCodexNiubashBundle(outputDirectory) {
  const bundle = await prepareCodexNiubashBundle()
  if (!bundle) {
    throw new Error(
      `Codex Niubash bundle is only supported on win32-x64 (got ${process.platform}-${process.arch})`
    )
  }
  await mkdir(outputDirectory, { recursive: true })
  const entries = (await readdir(bundle)).sort()
  const archive = join(outputDirectory, CODEX_NIUBASH_ARCHIVE_NAME)
  await tar.c({ cwd: bundle, file: archive, gzip: true, portable: true, noMtime: true }, entries)
  if ((await stat(archive)).size === 0) {
    throw new Error(`Packing ${CODEX_NIUBASH_ARCHIVE_NAME} produced an empty archive`)
  }
  await writeFile(`${archive}.sha256`, `${await sha256File(archive)}\n`)
  return archive
}

export async function unpackCodexNiubashBundle(inputDirectory) {
  const fingerprint = await codexNiubashFingerprint()
  const archive = join(inputDirectory, CODEX_NIUBASH_ARCHIVE_NAME)
  const expected = (await readFile(`${archive}.sha256`, 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error(`Invalid Codex Niubash checksum file: ${archive}.sha256`)
  }
  const actual = await sha256File(archive)
  if (actual !== expected) {
    throw new Error(`Codex Niubash archive checksum mismatch for ${CODEX_NIUBASH_ARCHIVE_NAME}`)
  }
  const bundlesRoot = join(cache, 'bundles')
  await mkdir(bundlesRoot, { recursive: true })
  const staging = await mkdtemp(join(bundlesRoot, '.unpack-'))
  const directory = join(bundlesRoot, fingerprint)
  try {
    await tar.x({ file: archive, cwd: staging, strict: true })
    if (!(await cachedBundle(staging, fingerprint))) {
      throw new Error(`Unpacked Codex Niubash bundle did not match fingerprint ${fingerprint}`)
    }
    await rm(directory, { force: true, recursive: true })
    await rename(staging, directory)
    return directory
  } finally {
    await rm(staging, { force: true, recursive: true, maxRetries: 5 })
  }
}

export async function stageCodexNiubashBundle(miodSlot) {
  const bundle = await prepareCodexNiubashBundle()
  if (bundle) {
    await cp(bundle, join(miodSlot, CODEX_NIUBASH_BUNDLE), { recursive: true })
  }
}

if (isDirectInvocation(import.meta.url, process.argv[1])) {
  const mode = process.argv[2]
  if (mode === 'fingerprint') {
    console.log(await codexNiubashFingerprint())
  } else if (mode === 'verify') {
    const bundle = await verifyCodexNiubashBundle()
    if (!bundle) {
      process.exit(1)
    }
    console.log(`Verified Codex Niubash runtime at ${bundle}`)
  } else if (mode === 'pack') {
    const outputDirectory = resolve(process.argv[3] ?? join(root, 'out/codex-niubash-release'))
    console.log(await packCodexNiubashBundle(outputDirectory))
  } else if (mode === 'unpack') {
    const inputDirectory = resolve(process.argv[3] ?? join(root, 'out/codex-niubash-release'))
    console.log(
      `Unpacked Codex Niubash runtime to ${await unpackCodexNiubashBundle(inputDirectory)}`
    )
  } else if (!mode) {
    const bundle = await prepareCodexNiubashBundle()
    if (bundle) {
      console.log(`Prepared Codex Niubash runtime at ${bundle}`)
    }
  } else {
    throw new Error(`Unknown command: ${mode}. Use fingerprint, verify, pack, or unpack.`)
  }
}

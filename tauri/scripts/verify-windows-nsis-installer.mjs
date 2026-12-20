#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { runProcessSync } from '@mio/process-host'
import {
  miodArtifactFilenames,
  miodMobileWebAssetFilenames
} from '../../src/shared/remote-runtime/miod-distribution/miod-artifacts.ts'
import {
  COMPAT_SERVER_TARGETS,
  pinnedNodeRuntimeAsset
} from '../../src/shared/node-runtime/node-runtime-pin.ts'
import {
  WSL_API_PROVIDER_HELPER_FILENAME,
  WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME,
  WSL_CLAUDE_PROFILE_HELPER_FILENAME,
  WSL_CODEX_ACCOUNT_HISTORY_HELPER_FILENAME,
  WSL_CODEX_CONFIG_SYNC_HELPER_FILENAME
} from '../../src/shared/remote-runtime/miod-distribution/remote-bundle-artifacts.ts'
import { openIdeaServerArtifact } from '../../src/shared/editor/openidea-distribution.ts'
import { verifyPackagedMiodTemplate } from '../../config/scripts/miod-distribution/template/verify-packaged-miod-template.cjs'

const SCRIPT_PATH = 'tauri/scripts/verify-windows-nsis-installer.mjs'
const USAGE = `Usage:
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON ${SCRIPT_PATH} --installer <setup.exe> --build-sha <40-char-sha> [options]

Options:
  --installer <path>  Windows Tauri NSIS installer to extract
  --build-sha <sha>   Full git commit expected in miod/out/package.json
  --7zip <path>       Path to 7z or 7za executable (alias: --7za)
  --keep-extracted    Keep the temporary extraction directory
  --help              Show this help`

const FULL_SHA = /^[0-9a-f]{40}$/i
const { PE_MACHINE, describePeMachine, readPeMachine } = createRequire(import.meta.url)(
  '../../config/scripts/native-build/windows/windows-pe-machine.cjs'
)

function parseArgs(argv) {
  const options = {
    installer: undefined,
    buildSha: undefined,
    sevenZip: undefined,
    keepExtracted: false,
    help: false
  }

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    const equals = argument.indexOf('=')
    const name = equals === -1 ? argument : argument.slice(0, equals)
    const inlineValue = equals === -1 ? undefined : argument.slice(equals + 1)
    const takeValue = () => {
      if (inlineValue !== undefined) {
        if (inlineValue === '') {
          throw new Error(`${name} requires a value. Run with --help for usage.`)
        }
        return inlineValue
      }
      const next = argv[++index]
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`${name} requires a value. Run with --help for usage.`)
      }
      return next
    }

    switch (name) {
      case '--help':
      case '-h':
        if (inlineValue !== undefined) {
          throw new Error(`${name} does not take a value.`)
        }
        options.help = true
        break
      case '--installer':
        options.installer = takeValue()
        break
      case '--build-sha':
        options.buildSha = takeValue()
        break
      case '--7zip':
      case '--7za':
        options.sevenZip = takeValue()
        break
      case '--keep-extracted':
        if (inlineValue !== undefined) {
          throw new Error(`${name} does not take a value.`)
        }
        options.keepExtracted = true
        break
      default:
        throw new Error(`Unknown option: ${argument}. Run with --help for usage.`)
    }
  }

  if (options.help) {
    return options
  }
  if (!options.installer || !options.buildSha) {
    throw new Error('--installer and --build-sha are required. Run with --help for usage.')
  }
  const buildSha = options.buildSha.trim().toLowerCase()
  if (!FULL_SHA.test(buildSha)) {
    throw new Error('--build-sha must be a full 40-character git commit SHA.')
  }
  return { ...options, buildSha }
}

function isFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true
}

function resolveSevenZip(explicitPath) {
  if (explicitPath !== undefined) {
    const candidate = resolve(explicitPath)
    if (!isFile(candidate)) {
      throw new Error(`7-Zip executable not found: ${candidate}`)
    }
    return candidate
  }

  const names = process.platform === 'win32' ? ['7z.exe', '7za.exe'] : ['7z', '7za']
  const directories = []
  const pathEntry = Object.entries(process.env).find(([key]) => key.toLowerCase() === 'path')?.[1]
  for (const entry of (pathEntry ?? '').split(delimiter)) {
    const directory = entry.trim().replace(/^"(.*)"$/, '$1')
    if (directory && isAbsolute(directory)) {
      directories.push(directory)
    }
  }
  if (process.platform === 'win32') {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      if (root) {
        directories.push(join(root, '7-Zip'))
      }
    }
  }

  for (const directory of directories) {
    for (const name of names) {
      const candidate = join(directory, name)
      if (isFile(candidate)) {
        return candidate
      }
    }
  }
  throw new Error('Could not find 7z or 7za. Pass its path with --7zip <path>.')
}

function findInstallRoots(extractDir) {
  const roots = new Set()
  const pending = [extractDir]
  while (pending.length > 0) {
    const current = pending.pop()
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue
      }
      const child = join(current, entry.name)
      if (
        basename(current).toLowerCase() === 'miod' &&
        entry.name.toLowerCase() === 'out' &&
        isFile(join(child, 'package.json'))
      ) {
        roots.add(dirname(current))
      }
      pending.push(child)
    }
  }
  return [...roots]
}

function payloadPath(root, relativePath) {
  return join(root, ...relativePath.split('/'))
}

function requireFile(root, relativePath) {
  const path = payloadPath(root, relativePath)
  const stats = statSync(path, { throwIfNoEntry: false })
  if (!stats?.isFile()) {
    throw new Error(`Missing payload file: ${relativePath} (under ${root})`)
  }
  if (stats.size === 0) {
    throw new Error(`Empty payload file: ${relativePath} (under ${root})`)
  }
  return path
}

function requireDirectory(root, relativePath) {
  const path = payloadPath(root, relativePath)
  if (statSync(path, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`Missing payload directory: ${relativePath} (under ${root})`)
  }
}

function readRequiredText(root, relativePath) {
  return readFileSync(requireFile(root, relativePath), 'utf8')
}

function readRequiredJson(root, relativePath) {
  try {
    return JSON.parse(readRequiredText(root, relativePath))
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Missing payload file:')) {
      throw error
    }
    throw new Error(
      `Invalid JSON in ${relativePath}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function requireX64Pe(path, label) {
  const machine = readPeMachine(path)
  if (machine !== PE_MACHINE.x64) {
    throw new Error(`${label} is not an x64 PE image (${describePeMachine(machine)}): ${path}`)
  }
}

function verifyPayload(root, buildSha) {
  requireX64Pe(requireFile(root, 'mio.exe'), 'Main executable')

  const miodPackage = readRequiredJson(root, 'miod/out/package.json')
  if (typeof miodPackage?.version !== 'string' || miodPackage.version.trim() === '') {
    throw new Error('miod/out/package.json is missing a version.')
  }
  if (miodPackage.commit !== buildSha) {
    throw new Error(
      `miod build commit mismatch: expected ${buildSha}, got ${String(miodPackage.commit ?? '<missing>')}`
    )
  }

  const target = readRequiredText(root, 'miod/.server-target').trim()
  if (target !== 'win32-x64') {
    throw new Error(`miod target mismatch: expected win32-x64, got ${target || '<empty>'}`)
  }

  const runtimeSha = readRequiredText(root, 'miod/.runtime-node').trim()
  if (runtimeSha !== pinnedNodeRuntimeAsset(target).executableSha256) {
    throw new Error(`Invalid miod/.runtime-node digest: ${runtimeSha || '<empty>'}`)
  }
  const nodeExe = requireFile(root, `runtimes/node-${runtimeSha}/node.exe`)
  requireX64Pe(nodeExe, 'Bundled Node runtime')
  const actualNodeSha = sha256File(nodeExe)
  if (actualNodeSha !== runtimeSha) {
    throw new Error(
      `Bundled Node runtime SHA-256 mismatch: expected ${runtimeSha}, got ${actualNodeSha}`
    )
  }

  const mobileAssets = miodMobileWebAssetFilenames(
    readRequiredText(root, 'miod/out/mobile-web/manifest.json')
  )
  for (const relativePath of miodArtifactFilenames(target, mobileAssets)) {
    const file = requireFile(root, `miod/${relativePath}`)
    if (/\.(?:node|dll|exe)$/i.test(relativePath)) {
      requireX64Pe(file, relativePath)
    }
  }
  for (const relativePath of [
    'miod/.version',
    'miod/tauri-runtime-supervisor.mjs',
    `miod/resources/relay/wsl/${WSL_API_PROVIDER_HELPER_FILENAME}`,
    `miod/resources/relay/wsl/${WSL_MAGPIE_CODEX_ACCOUNT_HELPER_FILENAME}`,
    `miod/resources/relay/wsl/${WSL_CLAUDE_PROFILE_HELPER_FILENAME}`,
    `miod/resources/relay/wsl/${WSL_CODEX_ACCOUNT_HISTORY_HELPER_FILENAME}`,
    `miod/resources/relay/wsl/${WSL_CODEX_CONFIG_SYNC_HELPER_FILENAME}`
  ]) {
    requireFile(root, relativePath)
  }
  requireX64Pe(
    requireFile(root, `miod/${openIdeaServerArtifact(true)}`),
    'Bundled OpenIDEA service'
  )

  requireX64Pe(
    requireFile(root, 'miod/bin/mio-administrator-restart.exe'),
    'Windows administrator restart launcher'
  )

  for (const relativePath of [
    'LICENSE.txt',
    'licenses/openidea/LICENSE',
    'licenses/openidea/NOTICE',
    'licenses/jetbrains-file-icons/LICENSE.md',
    'licenses/github-vscode-theme/LICENSE',
    'tray/mio-menu-barTemplate.png',
    'tray/mio-menu-barTemplate@2x.png'
  ]) {
    requireFile(root, relativePath)
  }
  requireDirectory(root, 'node_modules')

  const templateManifest = readRequiredJson(root, 'miod/resources/miod-template/miod-template.json')
  const templateTargets = Object.keys(templateManifest?.targets ?? {})
  if (!templateTargets.includes('win32-x64')) {
    throw new Error('Packaged miod template is missing the win32-x64 target.')
  }
  verifyPackagedMiodTemplate(
    join(root, 'miod', 'resources'),
    templateTargets.filter((templateTarget) => !COMPAT_SERVER_TARGETS.includes(templateTarget))
  )

  return {
    miodVersion: miodPackage.version,
    runtimeSha
  }
}

function extractAndVerify(options) {
  const installer = resolve(options.installer)
  if (!isFile(installer)) {
    throw new Error(`Installer not found: ${installer}`)
  }
  if (statSync(installer).size === 0) {
    throw new Error(`Installer is empty: ${installer}`)
  }

  const sevenZip = resolveSevenZip(options.sevenZip)
  const extractDir = mkdtempSync(join(tmpdir(), 'mio-nsis-verify-'))
  try {
    const result = runProcessSync({
      program: sevenZip,
      args: ['x', '-y', '-bd', '-bb0', `-o${extractDir}`, installer],
      stdio: 'inherit',
      timeoutMs: null
    })
    if (result.code !== 0) {
      throw new Error(
        `7-Zip extraction failed (${result.code ?? result.signal ?? 'unknown'}): ${installer}`
      )
    }

    const roots = findInstallRoots(extractDir)
    if (roots.length === 0) {
      throw new Error(`Could not locate miod/out/package.json under ${extractDir}`)
    }
    if (roots.length > 1) {
      throw new Error(
        `Found multiple install roots:\n${roots.map((root) => `  ${root}`).join('\n')}`
      )
    }

    const installRoot = roots[0]
    const payload = verifyPayload(installRoot, options.buildSha)
    return {
      installer,
      sevenZip,
      installRoot,
      buildSha: options.buildSha,
      ...payload
    }
  } finally {
    if (options.keepExtracted) {
      console.error(`[verify-windows-nsis] extracted files kept at ${extractDir}`)
    } else {
      rmSync(extractDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}

function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv)
    if (options.help) {
      console.log(USAGE)
      return
    }
    const result = extractAndVerify(options)
    console.log(
      [
        '[verify-windows-nsis] OK',
        `  installer: ${result.installer}`,
        `  7zip: ${result.sevenZip}`,
        `  build sha: ${result.buildSha}`,
        `  install root: ${result.installRoot}`,
        `  miod: ${result.miodVersion}`,
        `  node runtime: ${result.runtimeSha}`
      ].join('\n')
    )
  } catch (error) {
    console.error(`[verify-windows-nsis] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}

main()

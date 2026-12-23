import { buildDesktopHelpers } from './build-desktop-aot-runtime.mjs'
import { stageCodexNiubashBundle } from '../../config/scripts/miod-distribution/prebuilds/codex-niubash/package.mjs'
import { stageOpenIdeaServer } from '../../config/scripts/miod-distribution/prebuilds/stage-openidea-server.mjs'
import { stageMiodTemplate } from '../../config/scripts/miod-distribution/template/build-miod-template.mjs'
import { verifyPackagedMiodTemplate } from '../../config/scripts/miod-distribution/template/verify-packaged-miod-template.cjs'
import { readFile } from 'node:fs/promises'
import { runProcessSync } from '@mio/process-host'
import { build } from 'esbuild'
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const output = join(root, 'out', 'miod', 'tauri-runtime-supervisor.mjs')
const resourceRoot = join(root, 'tauri', 'resources')

await build({
  entryPoints: [join(root, 'tauri/scripts/runtime-supervisor.mjs')],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  outfile: output,
  // Why: esbuild wraps the CommonJS process-host dependency in a runtime
  // require; release Node runs the supervisor as a native ESM module.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"
  },
  sourcemap: false,
  minify: true,
  logLevel: 'error'
})

for (const name of ['miod', 'runtimes']) {
  const source = join(root, 'out', name)
  const destination = join(resourceRoot, name)
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(destination, { recursive: true })
  cpSync(source, destination, { recursive: true })
}

const miodSlot = join(resourceRoot, 'miod')
const target = (await readFile(join(miodSlot, '.server-target'), 'utf8')).trim()
const serverResources = join(miodSlot, 'resources')
// Why: Linux AppImages mount bundle.resources under /usr/lib, where linuxdeploy runs ldd/patchelf on every ELF (crashing on musl and altering glibc digests).
const templateParent = process.platform === 'linux' ? resourceRoot : serverResources
const templateDir = join(templateParent, 'miod-template')
rmSync(join(resourceRoot, 'miod-template'), { recursive: true, force: true })
rmSync(join(serverResources, 'miod-template'), { recursive: true, force: true })
if (process.env.MIO_MIOD_TEMPLATE_PATH) {
  cpSync(resolve(root, process.env.MIO_MIOD_TEMPLATE_PATH), templateDir, { recursive: true })
  verifyPackagedMiodTemplate(templateParent)
} else {
  // Local builds have only the native slot. Copy just the deployable files from it.
  stageMiodTemplate(templateParent, { [target]: join(root, 'out', 'miod') })
}
await buildDesktopHelpers(miodSlot, target)
await stageOpenIdeaServer(miodSlot, target)
if (target === 'win32-x64') {
  await stageCodexNiubashBundle(miodSlot)
}

// miod resolves the WSL account helpers relative to its own entry script.
if (target.startsWith('win32-')) {
  const guest = runProcessSync({
    program: process.execPath,
    args: [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      join(root, 'config/scripts/remote-host-build/wsl-guest/build-wsl-guest.mjs')
    ],
    env: { ...process.env, MIO_WSL_GUEST_OUT_ROOT: join(serverResources, 'relay') },
    stdio: 'inherit',
    timeoutMs: null
  })
  if (guest.code !== 0) {
    throw new Error(`Building the WSL guest programs failed with exit ${guest.code}.`)
  }
}

// Why fail loudly here: the packaged admin probe and miod CLI slot both run
// `miod/bin/mio.exe` from the resources bundle, and a bundle without it would
// only surface as Admin-unknown plus dead CLI registration on the installed app.
if (process.platform === 'win32') {
  const launcher = join(resourceRoot, 'miod', 'bin', 'mio.exe')
  if (!existsSync(launcher)) {
    throw new Error(`Packaged Tauri runtime is missing the Windows CLI launcher: ${launcher}`)
  }
}

// Why fail loudly here: the packaged elevation flow spawns
// `miod/bin/mio-administrator-restart.exe` beside the CLI launcher, and a
// bundle without it would only surface as a dead restart-as-administrator
// action on the installed app.
if (process.platform === 'win32') {
  const restartHelperSource = join(
    root,
    '.build',
    'windows-cli-launcher',
    process.arch,
    'mio-administrator-restart.exe'
  )
  if (!existsSync(restartHelperSource)) {
    throw new Error(
      `Packaged Tauri runtime is missing the Windows administrator restart helper: ${restartHelperSource}`
    )
  }
  copyFileSync(
    restartHelperSource,
    join(resourceRoot, 'miod', 'bin', 'mio-administrator-restart.exe')
  )
}

// Why fail loudly here: Darwin process observation spawns
// `miod/bin/mio-process-query` from the resources bundle, and a bundle
// without it would only surface as missing process data on macOS.
if (process.platform === 'darwin') {
  const processQuery = join(resourceRoot, 'miod', 'bin', 'mio-process-query')
  if (!existsSync(processQuery)) {
    throw new Error(
      `Packaged Tauri runtime is missing the Darwin process-query helper: ${processQuery}`
    )
  }
}

const require = createRequire(import.meta.url)
const { readPackage } = require('../../config/packaged-runtime-node-modules.cjs')
const { copyPackagedTranscribeCpp } = require('../../config/packaged-transcribe-cpp.cjs')

const nodeModulesDestination = join(resourceRoot, 'node_modules')
rmSync(nodeModulesDestination, { recursive: true, force: true })
mkdirSync(nodeModulesDestination, { recursive: true })
copyPackagedTranscribeCpp(readPackage, resourceRoot, process.platform, process.arch)

console.log(`Prepared Tauri runtime supervisor at ${output}`)

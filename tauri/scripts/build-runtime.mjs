import { build } from 'esbuild'
import { chmodSync, copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { currentTarget } from '../../config/scripts/miod-distribution/prebuilds/server-build-target.mjs'
import { stageOpenIdeaServer } from '../../config/scripts/miod-distribution/prebuilds/stage-openidea-server.mjs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  MIOD_CHILD_ENTRY_POINTS,
  MIOD_COMMONJS_MODULE_OPTIONS,
  MIOD_EXTERNAL_MODULES,
  buildMiodEntry,
  buildMiodCli,
  miodChildOutputFilename,
  externalNativeAddons
} from '../../config/scripts/miod-distribution/server-bundle/miod-entry-build.mjs'
import { stageMiodWindowsSecurity } from '../../config/scripts/miod-distribution/server-bundle/miod-windows-security.mjs'
import { stageMiodWindowsCliLauncher } from '../../config/scripts/miod-distribution/server-bundle/miod-windows-cli-launcher.mjs'
import { probeWindowsSecurityAddon } from '../../config/scripts/native-build/windows/build-windows-security-addon.mjs'
import { buildHostProcessQueryMacos } from '../../config/scripts/native-build/macos/build-process-query-macos.mjs'

const root = resolve(import.meta.dirname, '../..')
const output = join(root, '.cache', 'miod-dev')
mkdirSync(output, { recursive: true })
process.chdir(root)

if (!process.env.MIO_OPENIDEA_SERVER || !isAbsolute(process.env.MIO_OPENIDEA_SERVER)) {
  await stageOpenIdeaServer(output, currentTarget())
}

if (process.platform === 'win32') {
  const addon = join(output, 'windows-security.node')
  const existing = existsSync(addon)
    ? probeWindowsSecurityAddon(process.execPath, addon, process.arch)
    : null
  if (existing?.code !== 0 || existing?.stdout !== 'windows-security-ready') {
    stageMiodWindowsSecurity(root, output, `win32-${process.arch}`)
  }
  // Tauri's Node runtime has no Electron resources directory; stage the same native
  // launcher Electron ships so CLI registration and child-process PATH parity remain intact.
  stageMiodWindowsCliLauncher(root, output, `win32-${process.arch}`)
}

if (process.platform === 'darwin') {
  const processQuerySource = buildHostProcessQueryMacos(root)
  if (!processQuerySource) {
    throw new Error(
      'Unable to build the macOS process-query helper for the Tauri development runtime.'
    )
  }
  const processQueryDestination = join(output, 'bin', 'mio-process-query')
  mkdirSync(dirname(processQueryDestination), { recursive: true })
  copyFileSync(processQuerySource, processQueryDestination)
  chmodSync(processQueryDestination, 0o755)
}

for (const entry of Object.values(MIOD_CHILD_ENTRY_POINTS)) {
  await build({
    ...MIOD_COMMONJS_MODULE_OPTIONS,
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    outfile: join(output, miodChildOutputFilename(entry)),
    external: MIOD_EXTERNAL_MODULES,
    plugins: [externalNativeAddons],
    minify: false,
    sourcemap: false,
    define: { ...MIOD_COMMONJS_MODULE_OPTIONS.define, 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error'
  })
}
await buildMiodEntry(join(output, 'miod-server.js'))
await buildMiodCli(join(output, 'out', 'cli', 'index.js'))
console.log('Tauri development runtime built. This is not a release artifact.')

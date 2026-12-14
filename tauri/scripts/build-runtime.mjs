import { build } from 'esbuild'
import { mkdirSync, existsSync } from 'node:fs'
import { currentTarget } from '../../config/scripts/miod-distribution/prebuilds/server-build-target.mjs'
import { stageOpenIdeaServer } from '../../config/scripts/miod-distribution/prebuilds/stage-openidea-server.mjs'
import { isAbsolute, join, resolve } from 'node:path'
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

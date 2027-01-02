import { _electron as electron } from '@stablyai/playwright-test'
import { build as buildMain } from 'esbuild'
import { build as buildRenderer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const parent = path.join(root, '.bench-fixtures')
const mainEntry = path.join(root, 'tests/tools/benchmarks/spinner-rendering/main.ts')

export async function launchHiddenElectronFixture({
  fixtureDir,
  outputPrefix,
  reuseOutput,
  define,
  electronArgs = []
}) {
  mkdirSync(parent, { recursive: true })
  const output = reuseOutput
    ? realpathSync(reuseOutput)
    : mkdtempSync(path.join(parent, `${outputPrefix}-`))
  if (path.dirname(output) !== realpathSync(parent)) {
    throw new Error(`Fixture output must be inside ${parent}`)
  }
  const main = path.join(output, 'main.cjs')

  if (!reuseOutput) {
    await buildMain({
      entryPoints: [mainEntry],
      outfile: main,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron']
    })
    await buildRenderer({
      configFile: false,
      root: fixtureDir,
      base: './',
      logLevel: 'silent',
      plugins: [react(), tailwindcss()],
      resolve: { alias: { '@': path.join(root, 'src/renderer/src') } },
      ...(define ? { define } : {}),
      build: { outDir: path.join(output, 'renderer'), emptyOutDir: true }
    })
  }

  const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env
  const app = await electron.launch({
    args: [main, ...electronArgs],
    env: { ...env, MIO_BACKGROUND_LAUNCH: '1' }
  })
  return { app, output }
}

export function fixtureUrl(output) {
  return pathToFileURL(path.join(output, 'renderer/index.html'))
}

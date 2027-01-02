import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { build } from 'esbuild'
import { runBenchmarkGit } from '../measurement/pinned-benchmark-source.mjs'

const themeFile = 'mobile/src/theme/mobile-theme.ts'

function readAtRevision(ref, file) {
  const result = runBenchmarkGit(process.cwd(), ['show', `${ref}:${file}`])
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.outputTruncated, false)
  return result.stdout
}

export function createMobileProjectionLoader(originalFile) {
  async function load(file, contents, ref) {
    const result = await build({
      stdin: {
        contents,
        sourcefile: resolve(file),
        loader: 'ts',
        resolveDir: dirname(resolve(file))
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      write: false,
      logLevel: 'silent',
      tsconfigRaw: {},
      plugins: [
        {
          name: 'theme-only',
          setup(bundler) {
            // Older task modules imported the theme through a React Native barrel.
            bundler.onResolve({ filter: /mobile-tasks-dependencies$/ }, () =>
              ref
                ? { path: themeFile, namespace: 'historical-theme' }
                : { path: resolve(themeFile) }
            )
            bundler.onLoad({ filter: /.*/, namespace: 'historical-theme' }, () => ({
              contents: readAtRevision(ref, themeFile),
              resolveDir: dirname(resolve(themeFile)),
              loader: 'ts'
            }))
            const relocatedImports = new Map([
              [
                resolve('mobile/src/tasks/mobile-tasks-hosted-review'),
                resolve('mobile/src/tasks/hosted-review/mobile-tasks-hosted-review.ts')
              ],
              [
                resolve('mobile/src/tasks/mobile-tasks-item-mapping'),
                resolve('mobile/src/tasks/item-detail/mobile-tasks-item-mapping.ts')
              ]
            ])
            bundler.onResolve({ filter: /^\./ }, (args) => {
              if (args.importer !== resolve(originalFile)) {
                return
              }
              const target = relocatedImports.get(resolve(args.resolveDir, args.path))
              return target ? { path: target } : undefined
            })
          }
        }
      ]
    })
    return await import(
      `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
    )
  }
  return {
    revision: (ref) => load(originalFile, readAtRevision(ref, originalFile), ref),
    workspace: (file) => load(file, readFileSync(file, 'utf8')),
    async palette(ref) {
      const theme = await load(themeFile, readAtRevision(ref, themeFile))
      return theme.colors ?? theme.getMobilePalette()
    }
  }
}

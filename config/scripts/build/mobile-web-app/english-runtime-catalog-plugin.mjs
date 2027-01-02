import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'fflate'

const runtimeCatalog = fileURLToPath(
  new URL('../../../../mobile/src/i18n/en-runtime-required.json', import.meta.url)
)

// English must be available synchronously at startup. Share the native catalog decoder.
export const englishRuntimeCatalogPlugin = {
  name: 'mobile-english-runtime-catalog',
  setup(build) {
    build.onLoad({ filter: /[\\/]i18n[\\/]en-runtime-required\.json$/ }, async ({ path }) => {
      if (path !== runtimeCatalog) {
        return undefined
      }
      const bytes = gzipSync(await readFile(path), { level: 9, mtime: 0 })
      return {
        contents: `import { decodeLocaleCatalog } from './decode-locale-catalog'
          export default decodeLocaleCatalog('${Buffer.from(bytes).toString('base64')}', 'en')`,
        loader: 'js'
      }
    })
  }
}

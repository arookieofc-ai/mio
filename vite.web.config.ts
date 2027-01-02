import { markdownParserAliases } from './config/build-plugins/markdown-parser-exports'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createPdfjsViewerAssetsPlugin } from './config/build-plugins/pdfjs-viewer-assets'
import { createViteCacheRetentionPlugin } from './config/build-plugins/vite-cache-retention'
import {
  ignoreIneffectiveDynamicImport,
  RENDERER_CHUNK_SIZE_WARNING_LIMIT_KB
} from './config/build-plugins/rollup-warning-filter'
import { reactPluginOptions } from './config/build-plugins/react-compiler'
import { createRendererChunkGrouping } from './config/build-plugins/renderer-chunk-groups'
import { resolveBuildSourceCommit } from './config/scripts/build-identity/build-source-commit.mjs'

const rendererChunks = createRendererChunkGrouping()

export default defineConfig({
  root: resolve('src/renderer'),
  cacheDir: resolve('.cache/vite/web'),
  // Resolve assets relatively for reverse-proxy pairing prefixes such as /mio/web-index.html.
  base: './',
  plugins: [
    react(reactPluginOptions()),
    rendererChunks.plugin,
    tailwindcss(),
    createPdfjsViewerAssetsPlugin(),
    createViteCacheRetentionPlugin()
  ],
  define: {
    MIO_FEATURE_WALL_ENABLED: 'true',
    MIO_BUILD_COMMIT: JSON.stringify(resolveBuildSourceCommit())
  },
  resolve: {
    alias: {
      ...markdownParserAliases,
      // Pin the browser-safe UMD entry so an unpatched package.json cannot bundle lib/addon-ligatures.mjs (which imports node:diagnostics_channel).
      '@xterm/addon-ligatures': resolve(
        'node_modules/@xterm/addon-ligatures/lib/addon-ligatures.js'
      ),
      '@renderer': resolve('src/renderer/src'),
      '@': resolve('src/renderer/src')
    }
  },
  build: {
    outDir: resolve('out/web'),
    emptyOutDir: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: RENDERER_CHUNK_SIZE_WARNING_LIMIT_KB,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      output: { codeSplitting: { groups: rendererChunks.groups } },
      input: {
        'web-index': resolve('src/renderer/web-index.html'),
        space: resolve('src/renderer/space.html')
      },
      onwarn: ignoreIneffectiveDynamicImport
    }
  },
  worker: {
    format: 'es'
  }
})

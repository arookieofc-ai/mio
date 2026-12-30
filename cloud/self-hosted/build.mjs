import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

await build({
  entryPoints: [fileURLToPath(new URL('../apps/relay/dist/self-hosted/start.js', import.meta.url))],
  outfile: fileURLToPath(new URL('./dist/relay.mjs', import.meta.url)),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  banner: {
    js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url)"
  },
  external: ['pg-native', 'bufferutil', 'utf-8-validate']
})

import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { runProcessSync } from '@mio/process-host'
import { describeProcessFailure } from '../../config/scripts/tool-invocation/process-failure-message.mjs'
import { smokeSessionScannerService } from '../../config/scripts/miod-distribution/server-bundle/session-scanner-service-smoke.mjs'
import { smokeDesktopDaemon } from './smoke-desktop-daemon.mjs'

const require = createRequire(import.meta.url)

// Bind CJS paths to the installed slot. Bun's virtual paths cannot resolve native addons or disk workers.
function wrappedChild(slot, file) {
  const source = readFileSync(join(slot, file), 'utf8')
  return `
    const filename = join(dirname(process.execPath), ${JSON.stringify(file)})
    process.argv.splice(1, 2, filename)
    const childModule = { exports: {} }
    ;(function(exports, require, module, __filename, __dirname) {
      ${source}
    })(childModule.exports, createRequire(filename), childModule, filename, dirname(filename))
  `
}

export async function buildDesktopHelpers(slot, target) {
  if (
    !['linux', 'darwin'].includes(process.platform) ||
    !['x64', 'arm64'].includes(process.arch) ||
    target !==
      (process.platform === 'linux' ? `linux-${process.arch}-glibc` : `darwin-${process.arch}`)
  ) {
    return
  }
  const cpu = process.arch === 'arm64' ? 'aarch64' : 'x64'
  const compiler = require.resolve(`@oven/bun-${process.platform}-${cpu}/bin/bun`)
  const staging = mkdtempSync(join(dirname(slot), '.mio-aot-'))
  const program = join(slot, '.mio-runtime-staging')
  try {
    const entry = join(staging, 'desktop-aot-runtime.mjs')
    writeFileSync(
      entry,
      `
      import { createRequire } from 'node:module'
      import { dirname, join } from 'node:path'
      if (process.argv[2] === 'scanner') {
        ${wrappedChild(slot, 'session-scanner-service-entry.js')}
      } else if (process.argv[2] === 'daemon') {
        ${wrappedChild(slot, 'daemon-entry.js')}
      } else {
        throw new Error('Unknown Mio desktop helper')
      }
    `
    )
    const result = runProcessSync({
      program: compiler,
      args: [
        'build',
        '--compile',
        '--aot',
        '--aot-allow-code-from-disk',
        '--no-compile-autoload-dotenv',
        '--no-compile-autoload-bunfig',
        '--minify',
        '--outfile',
        program,
        entry
      ],
      cwd: staging,
      timeoutMs: 300_000,
      maxOutputBytes: 256 * 1024
    })
    if (result.code !== 0 || result.timedOut) {
      throw new Error(`Bun AOT compilation failed: ${describeProcessFailure(result)}`)
    }
    smokeSessionScannerService(slot, { helperProgram: program })
    await smokeDesktopDaemon(program)
    renameSync(program, join(slot, 'mio-runtime'))
  } finally {
    rmSync(program, { force: true })
    rmSync(staging, { recursive: true, force: true })
  }
}

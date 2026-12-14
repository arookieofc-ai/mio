import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { MIOD_SERVER_ENTRY_FILENAME } from '../../shared/remote-runtime/miod-distribution/miod-artifacts'
import {
  assertMiodServerRuntime,
  handoffToBundledMiod
} from './runtime-launch/miod-bundled-runtime'
import { MIOD_EXIT_CONFIGURATION } from './serve-startup/miod-configuration-exit'
import { enableMiodCompileCache } from './runtime-launch/miod-compile-cache'

declare const MIOD_SERVER_SHA256: string

async function launchMiod(): Promise<void> {
  if (await handoffToBundledMiod()) {
    return
  }
  await assertMiodServerRuntime()
  const entry = await realpath(process.argv[1] ?? __filename)
  const server = join(dirname(entry), MIOD_SERVER_ENTRY_FILENAME)
  if (
    createHash('sha256')
      .update(await readFile(server))
      .digest('hex') !== MIOD_SERVER_SHA256
  ) {
    throw new Error('The Mio server does not match its launcher')
  }
  await enableMiodCompileCache(dirname(entry))
  createRequire(entry)(server)
}

void launchMiod().catch((error: unknown) => {
  console.error('miod: failed to launch:', error)
  process.exit(MIOD_EXIT_CONFIGURATION)
})

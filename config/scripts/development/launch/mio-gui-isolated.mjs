import { spawnProcess } from '@mio/process-host'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createGuiIsolationEnvironment } from '../../../../tauri/scripts/gui-isolation-environment.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const inheritedAppData = process.env.APPDATA
const inheritedLocalAppData = process.env.LOCALAPPDATA
if (!inheritedAppData || !inheritedLocalAppData) {
  throw new Error('GUI isolation requires inherited APPDATA and LOCALAPPDATA.')
}

const protectedRoots = [
  join(homedir(), '.mio'),
  join(inheritedAppData, 'com.arookieofc.mio'),
  join(inheritedLocalAppData, 'com.arookieofc.mio')
]
const isolationRoot = mkdtempSync(join(tmpdir(), 'mio-gui-isolation-'))
const appData = join(isolationRoot, 'app-data')
const localAppData = join(isolationRoot, 'local-app-data')
for (const directory of [
  join(isolationRoot, 'miod'),
  join(isolationRoot, 'runtime-profile'),
  join(isolationRoot, 'credentials'),
  appData,
  localAppData,
  join(isolationRoot, 'home')
]) {
  mkdirSync(directory)
}

const isolatedExecutable = process.env.MIO_GUI_ISOLATION_EXECUTABLE
const environment = createGuiIsolationEnvironment({
  baseEnvironment: process.env,
  isolationRoot,
  protectedRoots,
  appData,
  localAppData
})
delete environment.MIO_GUI_ISOLATION_EXECUTABLE
environment.MIO_BACKGROUND_LAUNCH = '1'

const program = isolatedExecutable ?? (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm')
const child = spawnProcess({
  program,
  args: isolatedExecutable ? [] : ['run', 'dev:tauri'],
  cwd: root,
  env: environment,
  stdio: 'inherit'
})

const forwardSignal = (signal) => {
  try {
    child.kill(signal)
  } catch {
    // The child may have exited between the signal and this call.
  }
}
process.once('SIGINT', () => forwardSignal('SIGINT'))
process.once('SIGTERM', () => forwardSignal('SIGTERM'))

await new Promise((resolveExit) => {
  child.once('exit', (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0)
    resolveExit()
  })
})

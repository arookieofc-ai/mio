#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { prepareDevCliTerminalWrappers } from './dev-cli-terminal-wrapper.mjs'
import {
  canonicalizeFilesystemPath,
  resolveDevCliUserDataPath
} from '../instance-isolation/dev-instance-isolation.mjs'

const scriptPath = realpathSync(import.meta.filename)
const scriptDir = path.dirname(scriptPath)
const repoRoot = path.resolve(scriptDir, '..', '..', '..', '..')
const cliEntry = process.env.MIO_DEV_CLI_ENTRY_PATH ?? path.join(repoRoot, 'out', 'cli', 'index.js')

// Why: a production `mio` launcher marks its hop with this; it means nothing to the dev CLI.
delete process.env.MIO_CLI_HANDOFF

if (!existsSync(cliEntry)) {
  console.error("mio-dev: CLI not built yet. Run 'pnpm run build:cli' first.")
  process.exit(1)
}

// Why: target the profile this checkout's `pnpm dev` uses (per-worktree in linked worktrees).
process.env.MIO_USER_DATA_PATH = resolveDevCliUserDataPath({ repoRoot })
// Why: runtimes started by `mio-dev open`/`serve` export their owning checkout to sessions.
process.env.MIO_DEV_REPO_ROOT = canonicalizeFilesystemPath(repoRoot)
// Why: in a session this is easy to mistake for the session's own CLI; stderr keeps stdout parseable.
if (process.env.MIO_CLI_COMMAND) {
  console.error(
    `mio-dev: running this checkout's dev build on profile ${process.env.MIO_USER_DATA_PATH}, not this session's CLI (MIO_CLI_COMMAND=${process.env.MIO_CLI_COMMAND})`
  )
  // Why: the CLI puts MIO_CLI_COMMAND in recovery commands; replay them through this launcher,
  // not the session's CLI. Windows never forwarded to it, and a .mjs path is not runnable there.
  if (process.platform !== 'win32') {
    process.env.MIO_CLI_COMMAND = scriptPath
  }
}
// Why: custom dev profiles do not necessarily contain "mio-dev" in their path; carry explicit provenance into the CLI.
process.env.MIO_DEV_CLI_INVOCATION = '1'

const electronExecutable = getElectronExecutable()
if (!process.env.MIO_APP_EXECUTABLE && isRunnableFile(electronExecutable)) {
  process.env.MIO_APP_EXECUTABLE = electronExecutable
  process.env.MIO_APP_EXECUTABLE_NEEDS_APP_ROOT = '1'
}

// Why: headless `mio-dev serve` skips the Electron dev runner that normally installs terminal CLI shims.
prepareDevCliTerminalWrappers({
  repoRoot,
  userDataPath: process.env.MIO_USER_DATA_PATH,
  electronExecutable: process.env.MIO_APP_EXECUTABLE ?? electronExecutable
})

const result = spawnSync(process.execPath, [cliEntry, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env
})

if (result.signal) {
  process.kill(process.pid, result.signal)
}
process.exit(result.status ?? (result.error ? 1 : 0))

function getElectronExecutable() {
  if (process.platform === 'win32') {
    return path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron.exe')
  }
  return path.join(repoRoot, 'node_modules', '.bin', 'electron')
}

function isRunnableFile(candidate) {
  try {
    const stats = statSync(candidate)
    if (!stats.isFile()) {
      return false
    }
    if (process.platform === 'win32') {
      return true
    }
    accessSync(candidate, constants.X_OK)
    return true
  } catch {
    return false
  }
}

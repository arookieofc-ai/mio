import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { resolveTypecheckBuildInfoFile } from './typecheck-build-info-file.mjs'

export function supportsTsrs(platform = process.platform, arch = process.arch) {
  return (
    (platform === 'darwin' && arch === 'arm64') ||
    (platform === 'linux' && (arch === 'arm64' || arch === 'x64')) ||
    // tsrs ships @tsrs/win32-x64; verified on win32/x64 with tsconfig.tc.cli.json.
    (platform === 'win32' && arch === 'x64')
  )
}

export function resolveTsrsTypecheckCommand(config, root) {
  const { launcher, version } = resolveTsrsLauncher(root)
  return {
    program: process.execPath,
    args: [
      launcher,
      '--noEmit',
      '-p',
      config,
      '--composite',
      'false',
      '--incremental',
      'true',
      '--tsBuildInfoFile',
      resolveTypecheckBuildInfoFile(config, root, 'tsrs', version)
    ],
    cwd: root
  }
}

export function resolveTsrsLauncher(root) {
  let manifestPath
  try {
    manifestPath = createRequire(join(root, 'package.json')).resolve('tsrs/package.json')
  } catch (cause) {
    throw new Error('Local tsrs compiler is missing; run pnpm install, or pass --compiler=bun.', {
      cause
    })
  }
  const { bin, version } = JSON.parse(readFileSync(manifestPath, 'utf8'))
  return { launcher: join(dirname(manifestPath), bin.tsrs), version }
}

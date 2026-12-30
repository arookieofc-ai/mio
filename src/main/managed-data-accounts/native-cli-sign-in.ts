import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { runProcess } from '@mio/process-host'
import type { NativeCliAccountProvider } from '../../shared/agent-accounts/managed-account-types'
import {
  isNativeCliSignInPage,
  type NativeCliPrompt
} from '../../shared/agent-accounts/native-cli-sign-in'
import { bindNativeCliHome } from '../../shared/agent-launch/environment/native-cli-account-environment'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { hardenWindowsCredentialPath } from '../../shared/secure-storage/windows-credential-file-io'
import { stripAnsiEscapeSequences } from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import {
  withoutWindowsDriveMountDirs,
  readGuestWindowsDriveMountsAsync
} from '../wsl/filesystem/wsl-guest-windows-drive-path'
import { listLocalCommandPaths } from '../ipc/command-path/command-path-resolver'
import type { ManagedDataAccountService } from './service'

export const NATIVE_CLI_TIMEOUT_MS = 15 * 60_000

export type NativeCliChannel = {
  accountId?: string
  signal: AbortSignal
  onPrompt: (prompt: NativeCliPrompt) => void
}

export function parseNativeCliPrompt(
  provider: NativeCliAccountProvider,
  output: string
): NativeCliPrompt | null {
  const plain = stripAnsiEscapeSequences(output).replace(/^.*\b(?:error|failed)\b.*$/gim, '')
  const urls = plain.matchAll(/https:\/\/[^\s<>"']+(?=[\s<>"']|$)/g)
  let url: string | undefined
  for (const match of urls) {
    const candidate = match[0].replace(/[.,;)]+$/, '')
    // Grok links can carry a query split across writes. GitHub's device URL is fixed.
    if (provider === 'grok' && plain.endsWith(match[0])) {
      continue
    }
    if (isNativeCliSignInPage(provider, candidate)) {
      url = candidate
      break
    }
  }
  const code =
    /(?:^|[\s:])([A-Z0-9]{4}-[A-Z0-9]{4})(?=\s|[.,;]|$)/m.exec(plain)?.[1] ??
    /(?:code|Code)[:\s]+([A-Z0-9]{6,12})(?=\s|[.,;])/.exec(plain)?.[1]
  if (!url || (provider === 'copilot' && !code)) {
    return null
  }
  return { url, userCode: code ?? null }
}

async function findLoginCommand(
  provider: NativeCliAccountProvider,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
) {
  const setup = agentSessionSetupFor(provider)
  if (!setup || !('remoteLoginCommand' in setup)) {
    throw new Error('unavailable')
  }
  const [command, ...args] = setup.remoteLoginCommand
  const searchPath = env.PATH ?? env.Path ?? ''
  const paths = searchPath.split(delimiter).filter((path) => isAbsolute(path.replace(/^"|"$/g, '')))
  paths.push(join(homedir(), '.local', 'bin'))
  if (provider === 'grok') {
    paths.push(join(homedir(), '.grok', 'bin'))
  } else if (process.platform === 'win32' && env.LOCALAPPDATA) {
    paths.push(join(env.LOCALAPPDATA, 'GitHubCopilotCLI'))
  }
  const programs = await listLocalCommandPaths(command, {
    env: { ...env, PATH: paths.join(delimiter) }
  })
  for (const program of programs) {
    signal.throwIfAborted()
    const help = await runProcess({
      program,
      args: ['login', '--help'],
      env,
      signal,
      cwd: homedir(),
      timeoutMs: 8000,
      maxOutputBytes: 64 * 1024,
      terminationBarrier: true
    }).catch(() => null)
    if (help?.code === 0 && (help.stdout + help.stderr).includes(args[1])) {
      return { program, args }
    }
  }
  throw new Error('unavailable')
}

export async function signInNativeCli(
  service: ManagedDataAccountService,
  provider: NativeCliAccountProvider,
  baseEnv: NodeJS.ProcessEnv,
  channel: NativeCliChannel
): Promise<{ label: string }> {
  const { signal } = channel
  signal.throwIfAborted()
  const home = await mkdtemp(join(tmpdir(), `mio-${provider}-login-`))
  try {
    if (process.platform === 'win32' && !(await hardenWindowsCredentialPath(home, true))) {
      throw new Error('storage')
    }
    const env: NodeJS.ProcessEnv = { ...baseEnv, NO_COLOR: '1' }
    if (env.PATH) {
      env.PATH = withoutWindowsDriveMountDirs(env.PATH, await readGuestWindowsDriveMountsAsync())
    }
    bindNativeCliHome(env, provider, home)
    const command = await findLoginCommand(provider, env, signal)
    let output = ''
    let prompted: NativeCliPrompt | undefined
    const observe = (chunk: Buffer | string): void => {
      if (prompted?.userCode || signal.aborted) {
        return
      }
      output = (output + chunk.toString()).slice(-16384)
      const prompt = parseNativeCliPrompt(provider, output)
      if (prompt && (!prompted || (prompted.url === prompt.url && prompt.userCode))) {
        prompted = prompt
        channel.onPrompt(prompt)
      }
    }
    const result = await runProcess({
      ...command,
      cwd: homedir(),
      env,
      signal,
      timeoutMs: NATIVE_CLI_TIMEOUT_MS,
      maxOutputBytes: 64 * 1024,
      terminationBarrier: 'wait-for-posix-group',
      onStderr: observe,
      onStdout: observe
    })
    signal.throwIfAborted()
    if (result.timedOut) {
      throw new Error('expired')
    }
    if (result.code !== 0) {
      if (
        provider === 'copilot' &&
        /credential store|keychain|keyring|plaintext storage/i.test(result.stderr + result.stdout)
      ) {
        throw new Error('keychain')
      }
      throw new Error('login')
    }
    const state = await service
      .saveNativeLogin(provider, home, signal, channel.accountId)
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === 'identity') {
          throw error
        }
        signal.throwIfAborted()
        throw new Error('storage')
      })
    const account = state.accounts.find(
      (entry) => entry.id === (channel.accountId ?? state.activeAccountId)
    )
    if (!account) {
      throw new Error('storage')
    }
    return { label: account.label }
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 3 }).catch(() => {
      console.warn('[accounts] Could not remove the temporary CLI login directory.')
    })
  }
}

import { nativeCliOverrides } from '../../shared/agent-launch/environment/native-cli-account-environment'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HandlerContext } from '../dispatch/dispatch'
import { REPEATED_FLAG_SEPARATOR } from '../arguments/args'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { DATA_ACCOUNT_RUNTIME_CAPABILITY } from '../../shared/remote-runtime/protocol/account-runtime-capabilities'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  isNativeCliAccountProvider,
  type ManagedDataAccountProvider,
  type ManagedDataAccountsState,
  type ManagedDataRoster,
  type NativeCliAccountProvider
} from '../../shared/agent-accounts/managed-account-types'
import {
  withInteractiveLoginCleanup,
  type InteractiveLoginSession
} from './interactive-login-interruption'
import { nativeCliSignInRun } from '../../shared/agent-accounts/native-cli-sign-in-run'
import type { NativeCliSignInStatus } from '../../shared/agent-accounts/native-cli-sign-in'
import { getWslAccountTarget } from './account-wsl-location'
import { signInDevinWindows } from './devin-account-login'
import { dataAccountLabel, formatDataAccounts } from './account-list-format'

export async function assertDataAccountsSupported(ctx: HandlerContext): Promise<void> {
  const status = await ctx.client.call<RuntimeStatus>('status.get')
  if (!status.result.capabilities?.includes(DATA_ACCOUNT_RUNTIME_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Update this Mio host to manage agent accounts.'
    )
  }
}

function reauthorizationId(ctx: HandlerContext): string | undefined {
  const id = ctx.flags.get('reauthorize')
  if (
    id !== undefined &&
    (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
  ) {
    throw new RuntimeClientError('invalid_argument', 'Expected an account ID for --reauthorize.')
  }
  return id
}

export async function addDataAccount(
  ctx: HandlerContext,
  provider: 'opencode' | 'devin' | 'gemini',
  login: (
    command: string,
    args: string[],
    extraEnv: Record<string, string>,
    json: boolean,
    session: InteractiveLoginSession
  ) => Promise<void>
): Promise<void> {
  if (getWslAccountTarget(ctx.cwd)?.runtime === 'wsl') {
    throw new RuntimeClientError(
      'invalid_argument',
      'Run this command inside the WSL host runtime; Windows-hosted WSL account import is not supported.'
    )
  }
  const accountId = reauthorizationId(ctx)
  const label = ctx.flags.get('label') ?? provider
  if (typeof label !== 'string' || !label.trim() || label.trim().length > 120) {
    throw new RuntimeClientError('invalid_argument', '--label must contain 1–120 characters.')
  }
  const integration = ctx.flags.get('integration')
  if (
    integration !== undefined &&
    (provider !== 'opencode' ||
      typeof integration !== 'string' ||
      !integration.trim() ||
      integration.trim().startsWith('-'))
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--integration requires an OpenCode integration ID or name.'
    )
  }
  const loginOptions = readOpenCodeLoginOptions(ctx, provider)
  await assertDataAccountsSupported(ctx)
  const directory = mkdtempSync(join(tmpdir(), `mio-account-add-${provider}-`))
  const session: InteractiveLoginSession = {
    child: null,
    registering: false,
    terminationPromise: null
  }
  const result = await withInteractiveLoginCleanup(
    session,
    async () => {
      rmSync(directory, { recursive: true, force: true })
    },
    async () => {
      const dataHome = join(directory, 'data')
      if (provider === 'devin' && process.platform === 'win32') {
        await signInDevinWindows(dataHome)
      } else {
        const args =
          provider === 'opencode'
            ? [
                'auth',
                'login',
                ...(typeof integration === 'string' ? [integration] : []),
                ...loginOptions,
                '--standalone'
              ]
            : provider === 'gemini'
              ? []
              : ['auth', 'login', '--force-manual-token-flow']
        await login(
          provider,
          args,
          {
            ...(provider === 'gemini'
              ? {
                  GEMINI_CLI_HOME: dataHome,
                  ...Object.fromEntries(nativeCliOverrides.gemini.map((key) => [key, '']))
                }
              : {}),
            XDG_DATA_HOME: dataHome,
            XDG_CONFIG_HOME: join(directory, 'config'),
            XDG_CACHE_HOME: join(directory, 'cache'),
            XDG_STATE_HOME: join(directory, 'state'),
            ...(provider === 'opencode'
              ? {
                  OPENCODE_CONFIG_DIR: join(directory, 'config', 'opencode'),
                  OPENCODE_AUTH_CONTENT: '',
                  OPENCODE_DB: 'opencode.db'
                }
              : {})
          },
          ctx.json,
          session
        )
      }
      session.registering = true
      return ctx.client.call<ManagedDataAccountsState>('accounts.addDataFromHome', {
        provider,
        accountId,
        sourceDataHome: dataHome,
        label: label.trim()
      })
    }
  )
  printResult(result, ctx.json, (state) => formatDataAccounts(dataAccountLabel(provider), state))
}

// Form answers can hold secrets, so failure messages show only their keys.
export function redactLoginAnswers(args: string[]): string[] {
  return args.map((arg, index) =>
    args[index - 1] === '--answer' ? `${arg.slice(0, arg.indexOf('=') + 1)}<redacted>` : arg
  )
}

export function rejectOpenCodeLoginFlagsForAgent(ctx: HandlerContext, agent: string): void {
  if (agent !== 'opencode' && (ctx.flags.has('method') || ctx.flags.has('answer'))) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--method and --answer are only supported with --agent opencode.'
    )
  }
}

function readOpenCodeLoginOptions(
  ctx: HandlerContext,
  provider: ManagedDataAccountProvider
): string[] {
  rejectOpenCodeLoginFlagsForAgent(ctx, provider)
  const method = ctx.flags.get('method')
  // A leading dash would let OpenCode parse the value as its own flag, such as --server.
  if (
    method !== undefined &&
    (typeof method !== 'string' || !method.trim() || method.trim().startsWith('-'))
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--method requires an OpenCode login method ID.'
    )
  }
  const answer = ctx.flags.get('answer')
  // Split without dropping empty entries so `--answer=` is rejected instead of skipped.
  const answers = typeof answer === 'string' ? answer.split(REPEATED_FLAG_SEPARATOR) : []
  if (
    answer !== undefined &&
    (answers.length === 0 || answers.some((a) => a.indexOf('=') < 1 || a.startsWith('-')))
  ) {
    throw new RuntimeClientError('invalid_argument', '--answer must be written as key=value.')
  }
  return [
    ...(typeof method === 'string' ? ['--method', method] : []),
    ...answers.flatMap((value) => ['--answer', value])
  ]
}

export async function addNativeCliAccount(
  ctx: HandlerContext,
  provider: NativeCliAccountProvider
): Promise<void> {
  if (ctx.flags.has('label') || ctx.flags.has('integration')) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Native CLI accounts use the signed-in identity as their label.'
    )
  }
  await assertDataAccountsSupported(ctx)
  const run = nativeCliSignInRun({
    provider,
    accountId: reauthorizationId(ctx),
    wslDistro: getWslAccountTarget(ctx.cwd)?.wslDistro,
    call: async (method, params, timeoutMs) =>
      (await ctx.client.call<NativeCliSignInStatus>(method, params, { timeoutMs })).result,
    isLostAnswer: (error) => error instanceof RuntimeClientError && error.code === 'timeout',
    onChange: ({ prompt }) => {
      if (prompt) {
        process.stderr.write(
          `Open ${prompt.url}${prompt.userCode ? ` and enter ${prompt.userCode}` : ''}\n`
        )
      }
    }
  })
  await withInteractiveLoginCleanup(
    { child: null, registering: false, terminationPromise: null },
    async () => {
      if (!run.status || run.status.phase === 'waiting' || run.status.phase === 'starting') {
        await run.cancel()
      }
    },
    async () => {
      try {
        await run.run()
      } catch (error) {
        if (error instanceof Error && error.message === 'unavailable') {
          throw new RuntimeClientError(
            'unavailable',
            `Install or update the ${provider} CLI on this host.`
          )
        }
        if (error instanceof Error && error.message === 'keychain') {
          throw new RuntimeClientError(
            'unavailable',
            'Unlock or enable the system credential store on the Copilot host.'
          )
        }
        throw error
      }
    }
  )
  await dataAccounts(ctx, provider).list()
}

export function dataAccounts(ctx: HandlerContext, provider: ManagedDataAccountProvider) {
  const { client, json } = ctx
  const label = dataAccountLabel(provider)
  const target = getWslAccountTarget(ctx.cwd)
  const format = (state: ManagedDataAccountsState) => formatDataAccounts(label, state)
  const read = async () => {
    await assertDataAccountsSupported(ctx)
    if (target) {
      return client.call<ManagedDataAccountsState>('accounts.wslData', {
        target,
        request: { action: 'list', provider }
      })
    }
    const response = await client.call<ManagedDataRoster>('accounts.listData')
    const state = response.result[provider]
    if (!state) {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'Managed accounts are unavailable on this host.'
      )
    }
    return { ...response, result: state }
  }
  const mutate = async (action: 'select' | 'remove', accountId: string | null) => {
    const response = target
      ? await client.call<ManagedDataAccountsState>('accounts.wslData', {
          target,
          request: { action, provider, accountId }
        })
      : await client.call<ManagedDataAccountsState>(`accounts.${action}Data`, {
          provider,
          accountId
        })
    printResult(response, json, format)
  }
  return {
    label,
    hasSystemDefault: true,
    choices: async () =>
      (await read()).result.accounts.map((account) => ({ id: account.id, names: [account.label] })),
    list: async () => {
      if (json && !target && !isNativeCliAccountProvider(provider)) {
        await assertDataAccountsSupported(ctx)
        const result = await client.call<ManagedDataRoster>('accounts.listData')
        printResult(result, true, () => '')
        return
      }
      printResult(await read(), json, format)
    },
    select: (accountId: string | null) => mutate('select', accountId),
    remove: (accountId: string) => mutate('remove', accountId)
  }
}

import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  assertCodexReplayAccount,
  codexReplayAccount,
  codexReplayGeneration
} from '../launch/codex-replay-account'
import { codexUnsentAcquireFailure } from '../../app-server/codex-startup-outcome'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  connectCodexChannel,
  spawnCodexAppServerConnection,
  spawnRelayedCodexAppServerConnection,
  type CodexAppServerLaunch
} from '../../app-server/codex-app-server-connection'
import { openSharedCodexChat } from '../../app-server/shared-servers/codex-shared-server-key'
import { sharedCodexServerPool } from '../../app-server/shared-servers/codex-shared-server-pool'
import { CodexSharedServerUncontainedError } from '../../app-server/shared-servers/codex-shared-server-windows-job'
import { codexSkillRoots } from '../launch/codex-structured-skill-roots'
import { takeProviderRelayHandedBack } from '../../../provider-relay/app-provider-relays'
import type {
  CodexStructuredLaunch,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'

type CodexConnectionOpen = NonNullable<CodexStructuredSessionAdapterDeps['openConnection']>

const sharedOpeners = new WeakSet<CodexConnectionOpen>()

/** A shared server is many chats' process, so no one chat's recovery may ever signal it. */
export function opensSharedCodexServer(open: CodexConnectionOpen): boolean {
  return sharedOpeners.has(open)
}

/** Off or a custom Codex command: the chat spawns its own app-server (relayed on macOS and Linux).
 *  On: it leases a thread on a shared one. */
export function codexConnectionOpener(
  deps: Pick<CodexStructuredSessionAdapterDeps, 'openConnection' | 'sharedServers'>,
  sessionId: string,
  launch: Pick<
    CodexStructuredLaunch,
    | 'visuals'
    | 'linkedSkillsRoot'
    | 'codexVersion'
    | 'customCommand'
    | 'verifyAccount'
    | 'appBoundGrants'
    | 'remoteAgent'
    | 'model'
    | 'ephemeral'
  > & { codexHome?: string | null },
  /** The chat's start: cancelled or superseded, or its Stop aborted the signal. */
  startup: {
    attempt?: { readonly cancelled: boolean }
    signal?: AbortSignal | undefined
    accountFence?: AgentSessionAccountHome | undefined
    targetAccountId?: string | null | undefined
  } = {},
  platform: NodeJS.Platform = process.platform,
  pool: () => Pick<ReturnType<typeof sharedCodexServerPool>, 'open'> = sharedCodexServerPool
): CodexConnectionOpen {
  const { remoteAgent } = launch
  const fence = startup.accountFence
  const direct = platform === 'win32' || launch.appBoundGrants || launch.ephemeral
  const shared = !launch.customCommand && deps.sharedServers?.() === true
  if (fence && (remoteAgent || deps.openConnection || launch.verifyAccount || direct || shared)) {
    throw launchAccountFencedError()
  }
  if (remoteAgent) {
    return async (spec, handlers) => {
      const { openSshCodexChannel } = await import('../../../ssh/direct/direct-ssh-codex-channel')
      const channel = await openSshCodexChannel(remoteAgent, startup.signal)
      return connectCodexChannel(spec, handlers ?? {}, channel)
    }
  }
  const cancelled = () => startup.attempt?.cancelled === true || startup.signal?.aborted === true
  const home = launch.codexHome ?? null
  const verify = launch.verifyAccount
  const check = verify
    ? async () => {
        await verify(home)
        if (cancelled()) {
          throw launchAccountFencedError()
        }
      }
    : undefined
  if (deps.openConnection) {
    const open = deps.openConnection
    return check
      ? async (...args) => {
          await check()
          return open(...args)
        }
      : open
  }
  if (check && !shared) {
    return (spec, handlers) =>
      spawnCodexAppServerConnection({ ...spec, beforeSpawn: check }, handlers)
  }
  // A chat's own app-server runs under the terminal daemon where it can, so it survives a restart.
  // Windows launches its own as always when it doesn't share, and so does a bot's chat: its grants
  // end with this app.
  if (!shared) {
    if (direct) {
      return spawnCodexAppServerConnection
    }
    return async (spec, handlers) => {
      const home = launch.codexHome ?? spec.env?.CODEX_HOME ?? null
      const account = fence ?? (await codexReplayAccount(home, spec.cwd))
      const guard = async () => {
        if (fence) {
          await assertCodexReplayAccount(fence, home, spec.cwd)
        }
        startup.signal?.throwIfAborted()
        if (startup.attempt?.cancelled) {
          throw launchAccountFencedError()
        }
      }
      await guard()
      try {
        return await spawnRelayedCodexAppServerConnection(sessionId, {
          beforeSpawn: guard,
          ...(fence ? { only: 'spawn' } : {})
        })(spec, handlers)
      } catch (error) {
        throw codexUnsentAcquireFailure(error, fence ? undefined : account, sessionId)
      }
    }
  }
  const skillRoots = codexSkillRoots({
    ...(launch.visuals ? { visualsSkillsRoot: launch.visuals.skill.skillsRoot } : {}),
    ...(launch.linkedSkillsRoot ? { linkedSkillsRoot: launch.linkedSkillsRoot } : {})
  })
  const open: CodexConnectionOpen = async (connectionLaunch, handlers) => {
    // A pooled launch retires a hand-back's exemption, as a relayed one does.
    takeProviderRelayHandedBack(sessionId)
    let spec: CodexAppServerLaunch = connectionLaunch
    if (check) {
      const account = await codexReplayAccount(home, connectionLaunch.cwd)
      await check()
      if (!account) {
        sharedOpeners.delete(open)
        return spawnCodexAppServerConnection({ ...connectionLaunch, beforeSpawn: check }, handlers)
      }
      spec = {
        ...connectionLaunch,
        accountGeneration: JSON.stringify([
          startup.targetAccountId,
          codexReplayGeneration(account)
        ]),
        beforeSpawn: async () => {
          await assertCodexReplayAccount(account, home, connectionLaunch.cwd)
          await check()
        }
      }
    }
    return openSharedCodexChat(
      pool(),
      spec,
      handlers ?? {},
      {
        sessionId,
        skillRoots,
        codexVersion: launch.codexVersion ?? null
      },
      cancelled
    ).catch((error: unknown) => {
      if (error instanceof CodexSharedServerUncontainedError && !cancelled()) {
        // The chat's own server from here: recovery may signal it.
        sharedOpeners.delete(open)
        return spawnCodexAppServerConnection(spec, handlers)
      }
      throw error
    })
  }
  sharedOpeners.add(open)
  return open
}

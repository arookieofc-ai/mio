import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { assertCodexReplayAccount, codexReplayAccount } from '../launch/codex-replay-account'
import { codexUnsentAcquireFailure } from '../../app-server/codex-startup-outcome'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  connectCodexChannel,
  spawnCodexAppServerConnection,
  spawnRelayedCodexAppServerConnection
} from '../../app-server/codex-app-server-connection'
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
  if (deps.openConnection) {
    return deps.openConnection
  }
  // A reused server may still hold a login from before this account was verified.
  if (launch.verifyAccount) {
    return spawnCodexAppServerConnection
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
  const open: CodexConnectionOpen = (connectionLaunch, handlers) => {
    // A pooled launch retires a hand-back's exemption, as a relayed one does.
    takeProviderRelayHandedBack(sessionId)
    return pool()
      .open(connectionLaunch, handlers ?? {}, {
        sessionId,
        skillRoots,
        codexVersion: launch.codexVersion ?? null
      })
      .catch((error: unknown) => {
        // A chat nobody waits for any more gets no server of its own.
        const stopped = startup.attempt?.cancelled === true || startup.signal?.aborted === true
        if (error instanceof CodexSharedServerUncontainedError && !stopped) {
          // The chat's own server from here: recovery may signal it.
          sharedOpeners.delete(open)
          return spawnCodexAppServerConnection(connectionLaunch, handlers)
        }
        throw error
      })
  }
  sharedOpeners.add(open)
  return open
}

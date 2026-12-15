import type { AgentSessionProviderHandleLink } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { AcpStructuredLaunch } from '../launch/acp-structured-launch-resolution'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import type { AcpSessionStarted } from '../protocol/acp-session-setup'
import { ACP_HANDLE_TRANSPORT } from '../session/acp-structured-agent-definitions'
import type { AcpStructuredSessionAdapterDeps } from '../session/acp-structured-session-adapter-deps'
import type { AcpStructuredChild } from '../session/children/acp-structured-child'
import type { acpReopenTakeover } from '../session/start/acp-session-reopen-failure'
import type { AcpStructuredOptions } from './acp-structured-options'
import { antigravityModelCursor, restoreAntigravityReplacementModel } from './acp-replacement-model'

export async function completeAcpHandshakeLink(
  input: {
    launch: AcpStructuredLaunch
    connection: AcpStructuredConnection
    options: AcpStructuredOptions
    acquire: { fence: number; options?: Readonly<Record<string, string>> }
    child: AcpStructuredChild
    deps: AcpStructuredSessionAdapterDeps
    signal: AbortSignal
  },
  started: AcpSessionStarted,
  takeover: Awaited<ReturnType<typeof acpReopenTakeover>> | null
): Promise<AgentSessionProviderHandleLink> {
  const { launch, acquire, connection, options, child, deps } = input
  const { agent } = launch.spec
  if (started.kind === 'new' && launch.launchModel) {
    options.adoptLaunchModel(launch.launchModel)
  }
  const recordsModel = agent === 'antigravity'
  if (recordsModel && takeover && started.kind === 'new' && !connection.kept) {
    await restoreAntigravityReplacementModel(input)
  }
  const previous = !takeover ? launch.resume?.cursor : undefined
  const cursor = recordsModel
    ? (connection.kept && previous) || antigravityModelCursor(options) || previous
    : undefined
  const handle = { transport: ACP_HANDLE_TRANSPORT, agent, nativeId: started.sessionId }
  const persist = deps.persistResumePoint
  if (recordsModel && persist) {
    let saved = cursor
    let pending = Promise.resolve()
    child.modelResume = {
      sync() {
        const next = antigravityModelCursor(options)
        if (!next) {
          return pending
        }
        pending = pending
          .then(async () => {
            if (next === saved) {
              return
            }
            await persist({
              sessionId: child.sessionId,
              fence: acquire.fence,
              handle: { ...handle, resumeCursor: next }
            })
            saved = next
          })
          .catch((error: unknown) => {
            deps.logger?.warn('ACP resume cursor update was not persisted', {
              scope: 'acp-resume-cursor',
              sessionId: child.sessionId,
              error
            })
          })
        return pending
      },
      drain: () => pending
    }
  }
  return {
    linkId: deps.mintLinkId?.() ?? `${agent}-${acquire.fence}-${started.sessionId}`.slice(0, 128),
    handle: { ...handle, ...(cursor ? { resumeCursor: cursor } : {}) },
    origin: started.kind === 'new' ? 'created' : 'resumed',
    mintedAtFence: acquire.fence,
    observedAt: (deps.now ?? Date.now)(),
    ...takeover
  }
}

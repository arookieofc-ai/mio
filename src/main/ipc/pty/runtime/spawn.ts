import { runPtySpawn, normalizePtySpawnSessionId } from '../spawn/spawn-operation'
import { requireAcceptedSpawn } from '../spawn/spawn-outcome'
import type { PtyRuntimeControllerDeps } from './controller-deps'
import { prepareRuntimePtySpawn } from './spawn-preflight'
import { applyAgentLaunchPluginHook } from '../spawn/spawn-agent-launch-plugin-hook'
import { buildRuntimePtySpawnOptions } from './spawn-options'
import { commitRuntimePtySpawn } from './spawn-commit'
import { createRuntimePtySpawnState, type RuntimePtySpawnArgs } from './spawn-state'
import { ptySpawnPaneFromIds } from '../host-env/spawn-pane-env'
import {
  rememberWindowsFallbackLockProvenPty,
  takeRuntimeCodexAccountRestart,
  takeRuntimeWindowsFallbackSpawn,
  type RuntimeCodexRestartEntry
} from '../host-env/codex-restart-runtime'
import {
  commitRuntimeSpawnHiddenDelivery,
  markRuntimeSpawnHiddenBeforeSpawn,
  releaseRuntimeSpawnPreSpawnHiddenMark
} from './spawn-hidden-delivery'

/** Runtime projection stays inside the admitted start, so a rejected start withdraws its new pane. */
export async function spawnPtyFromRuntimeController(
  deps: PtyRuntimeControllerDeps,
  request: RuntimePtySpawnArgs
) {
  const args = { ...request, sessionId: normalizePtySpawnSessionId(request.sessionId) }
  const ctx = createRuntimePtySpawnState(deps, args)
  let launchSessionOptions = args.appliedSessionOptions
  let codexAccountRestart: RuntimeCodexRestartEntry | undefined
  const outcome = await runPtySpawn({
    state: ctx,
    prepare: async () => {
      const planned = ctx.args.command
      ctx.args = await applyAgentLaunchPluginHook(ctx.args, deps.runtime)
      if (!ctx.args.connectionId && ctx.args.launchAgent === 'codex') {
        codexAccountRestart = takeRuntimeCodexAccountRestart(ptySpawnPaneFromIds(ctx.args)?.paneKey)
      }
      // A plugin's own command may not apply the planned options.
      if (ctx.args.command !== planned) {
        if (args.accountRestart) {
          throw new Error('terminal_switch_resume_changed')
        }
        launchSessionOptions = undefined
      }
      await prepareRuntimePtySpawn(ctx, codexAccountRestart)
      await buildRuntimePtySpawnOptions(ctx)
    },
    facts: () => ({
      sessionId: ctx.sessionId,
      savedResumePaneKey: ctx.spawnIdentityPaneKey,
      launchConfig: ctx.args.launchConfig,
      launchSessionOptions,
      suppressRefusedLaunch: () => {
        ctx.launchCommand = undefined
        launchSessionOptions = undefined
        ctx.env = ctx.spawnOptions.env
      },
      paneKey: ctx.spawnIdentityPaneKey,
      preAllocatedHandle: args.preAllocatedHandle,
      validateDispatch: () => {
        if (args.accountRestart && (!args.accountRestart() || !ctx.launchCommand)) {
          throw new Error('terminal_switch_superseded')
        }
      },
      beforeProviderSpawn: () => markRuntimeSpawnHiddenBeforeSpawn(ctx),
      reportPtySpawnCommitted: () => ctx.reportPtySpawnCommitted()
    }),
    commit: () => {
      if (!ctx.result.isReattach) {
        Object.assign(ctx.result, {
          ...(ctx.agentResumeUnavailable ? { agentResumeUnavailable: true as const } : {}),
          launchConfig: ctx.args.launchConfig,
          launchAgent: ctx.args.launchAgent,
          launchToken: ctx.args.launchToken,
          resumeProviderSession: ctx.codexResumeArgvDropped
            ? undefined
            : ctx.args.resumeProviderSession
        })
      }
      return commitRuntimePtySpawn(ctx)
    },
    onCommitted: () => commitRuntimeSpawnHiddenDelivery(ctx),
    releaseHiddenMark: () => releaseRuntimeSpawnPreSpawnHiddenMark(ctx),
    adoption: () => ({ completed: args.adoptedStablePane })
  })
  const result = requireAcceptedSpawn(outcome)
  if (takeRuntimeWindowsFallbackSpawn(ctx) && result.id) {
    rememberWindowsFallbackLockProvenPty(result.id)
  }
  let stablePaneOwner = result.stablePaneOwner
  if (outcome.owner && args.worktreeId) {
    const handle = stablePaneOwner?.handle ?? outcome.owner.handle ?? args.preAllocatedHandle
    if (!handle) {
      throw new Error('terminal_pane_owner_unknown')
    }
    stablePaneOwner = { handle, tabId: outcome.owner.tabId, leafId: outcome.owner.leafId }
  }
  return {
    ...result,
    wslDistro: result.wslDistro ?? undefined,
    ...(stablePaneOwner ? { stablePaneOwner } : {}),
    ...(result.agentSessionEnsure ? { agentSessionEnsure: result.agentSessionEnsure } : {}),
    ...(result.startupCwdFallback ? { startupCwdFallback: result.startupCwdFallback } : {})
  }
}

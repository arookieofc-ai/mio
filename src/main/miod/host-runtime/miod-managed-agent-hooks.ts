import { getClaudeAgentViewService } from '../../claude/agent-view/agent-view-service'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { startCodexHooks } from '../../codex/hooks/reconciliation/codex-hook-reconcile'
import { adoptLoginShellAgentHomes } from '../../agent-hooks/installation/agent-home-login-shell'
import { hydrateAgentCliShellPath } from '../../agent-hooks/installation/local-agent-cli-presence'
import { isAgentStatusHooksEnabledForAgent } from '../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import {
  reconcileStartupManagedAgentHooks,
  startDesktopAgentHooks
} from '../../agent-hooks/installation/managed-agent-hook-startup'
import { ensureAgentHookBirthProof } from '../../agent-hooks/installation/agent-hook-birth-proof'
import {
  afterAgentHookDecision,
  agentHookHostSettings,
  applyHookSettings,
  hookServerSettings,
  updateHookTransport
} from '../../agent-hooks/installation/agent-hook-host-settings'
import { wslHookRelayManager } from '../../agent-hooks/wsl-relay/wsl-hook-relay-manager'
import { refreshInstalledOpenCodeStatusPlugins } from '../../opencode/status-hooks/opencode-status-plugin-startup-refresh'
import type { Store } from '../../persistence/loading-store/store'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import type { AgentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { installLocalHookRootEvidence } from '../../agent-hooks/observations/local-hook-root-evidence'
import { botToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import { startMcpAgentFileSync } from '../../mcp-servers/agent-files/mcp-agent-file-sync'
import { isGuiIsolationMode } from './miod-gui-isolation'

/** SSH and WSL-host panes run beside this host, so it proves which agent owns each pane, from the
 *  first record its startup replay reads. */
export async function startMiodAgentHookServer(
  server: AgentHookServer,
  options: {
    store: Store
    localDesktop: boolean
    userDataPath: string
    getRuntime: Parameters<typeof hookServerSettings>[1]
    registerCleanup: (cleanup: BackendServiceCleanup) => void
  }
): Promise<void> {
  const { store, localDesktop, userDataPath, getRuntime, registerCleanup } = options
  const proof = localDesktop ? ensureAgentHookBirthProof(store) : null
  wslHookRelayManager.setManagedHookSettingsResolver(() =>
    agentHookHostSettings(store.getSettings(), true)
  )
  installLocalHookRootEvidence(server)
  await server.start({
    env: 'production',
    userDataPath,
    ...hookServerSettings(store.getSettings(), getRuntime)
  })
  let stopping = false
  const unsubscribe = store.onSettingsChanged((updates, settings) =>
    updateHookTransport(server, wslHookRelayManager, updates, settings)
  )
  registerCleanup(() => {
    stopping = true
    unsubscribe()
  })
  // A completed check can release an existing profile without a settings write.
  void proof?.then(() => {
    if (!stopping) {
      applyHookSettings(server, store.getSettings())
    }
  })
}

/** The agents' loopback listeners: the hook server and the bots' tool relay. */
export function stopMiodAgentListeners(server: AgentHookServer): void {
  server.stop()
  botToolRelay.close()
}

/**
 * Reconcile hooks at startup as well as setting changes so newly managed hosts report status immediately.
 * Call `readinessPublished` once readiness is out; work held off the ready path starts then.
 */
export function startMiodManagedAgentHooks(
  store: Store,
  desktopHomes:
    | Pick<
        Parameters<typeof startDesktopAgentHooks>[0],
        'resolveCodexAccountHomes' | 'resolveCodexLaunchHome'
      >
    | undefined,
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): { readinessPublished: () => void } {
  if (isGuiIsolationMode()) {
    return { readinessPublished: () => {} }
  }
  const published = Promise.withResolvers<void>()
  let stopping = false
  void afterAgentHookDecision(store, (settings) => {
    if (stopping) {
      return
    }
    const agentView = getClaudeAgentViewService()
    void agentView.reconcile(settings)
    registerCleanup(
      store.onSettingsChanged((_updates, next) => {
        void agentView.reconcile(next)
      })
    )
    if (!isGuiIsolationMode()) {
      void refreshInstalledOpenCodeStatusPlugins(settings).catch((error) => {
        console.warn('[miod] could not refresh OpenCode status plugins:', error)
      })
    }
  })
  registerCleanup(() => {
    stopping = true
  })
  const getSettings = () => store.getSettings()
  const shouldHydrateShellPath = getAppEnvironment().isPackaged()
  if (desktopHomes) {
    startDesktopAgentHooks({
      store,
      providerMaintenanceReady: published.promise,
      isPackaged: shouldHydrateShellPath,
      installManagedHooks: true,
      isQuitting: () => stopping,
      ...desktopHomes
    })
  } else {
    startCodexHooks({
      pathReady: shouldHydrateShellPath ? hydrateAgentCliShellPath() : Promise.resolve(),
      // Every miod host defers this; it pays off on WSL, where finding codex stats Windows-drive PATH.
      startAfter: published.promise,
      isEnabled: () => isAgentStatusHooksEnabledForAgent(getSettings(), 'codex'),
      resolveLaunchHome: () => null
    })
    void adoptLoginShellAgentHomes().then(() =>
      reconcileStartupManagedAgentHooks({
        getSettings,
        isQuitting: () => stopping,
        shouldHydrateShellPath
      })
    )
  }
  // Grok's, Cursor's and Droid's own MCP files follow this host's list; off with its switch.
  void published.promise.then(() => {
    if (!stopping) {
      if (!isGuiIsolationMode()) {
        registerCleanup(startMcpAgentFileSync())
      }
    }
  })
  return { readinessPublished: () => published.resolve() }
}

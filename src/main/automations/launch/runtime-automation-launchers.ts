import { trimBoundedCollection } from '../../../shared/collections/bounded-collection'
import type { Store } from '../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { AutomationChatLauncher, AutomationLauncher } from './automation-launch'
import type { launchAutomationChatAgent } from './automation-chat-agent-launch'
import type { launchAutomationTerminalAgent } from './automation-terminal-launch'
import type { automationRunSetupSkip } from './automation-run-setup-skip'

const MAX_REMEMBERED_LAUNCHES = 256

type ChatLaunchDeps = {
  launchAutomationChatAgent: typeof launchAutomationChatAgent
  automationRunSetupSkip: typeof automationRunSetupSkip
}

type TerminalLaunchDeps = {
  launchAutomationTerminalAgent: typeof launchAutomationTerminalAgent
  automationRunSetupSkip: typeof automationRunSetupSkip
}

export function createRuntimeAutomationLaunchers(store: Store, runtime: MioRuntimeService) {
  // Launch handles remain usable before pane-key lookup resolves.
  const launchedHandles = new Map<string, string>()
  let chatLaunchDeps: ChatLaunchDeps | null = null
  let terminalLaunchDeps: TerminalLaunchDeps | null = null
  const loadChatLaunchDeps = async (): Promise<ChatLaunchDeps> => {
    if (chatLaunchDeps) {
      return chatLaunchDeps
    }
    const [{ launchAutomationChatAgent: launch }, { automationRunSetupSkip: setupSkip }] =
      await Promise.all([
        import('./automation-chat-agent-launch'),
        import('./automation-run-setup-skip')
      ])
    chatLaunchDeps = { launchAutomationChatAgent: launch, automationRunSetupSkip: setupSkip }
    return chatLaunchDeps
  }
  const loadTerminalLaunchDeps = async (): Promise<TerminalLaunchDeps> => {
    if (terminalLaunchDeps) {
      return terminalLaunchDeps
    }
    const [{ launchAutomationTerminalAgent: launch }, { automationRunSetupSkip: setupSkip }] =
      await Promise.all([
        import('./automation-terminal-launch'),
        import('./automation-run-setup-skip')
      ])
    terminalLaunchDeps = {
      launchAutomationTerminalAgent: launch,
      automationRunSetupSkip: setupSkip
    }
    return terminalLaunchDeps
  }
  const chatDispatcher: AutomationChatLauncher = Object.assign(
    async (request: Parameters<AutomationChatLauncher>[0]) => {
      const deps = chatLaunchDeps ?? (await loadChatLaunchDeps())
      const { terminalHandle, ...launched } = await deps.launchAutomationChatAgent(runtime, {
        ...request,
        runs: store.listAutomationRuns(request.automation.id)
      })
      const launch = {
        ...launched,
        ...('repo' in request.target
          ? await deps.automationRunSetupSkip(
              runtime,
              request.automation,
              request.target.repo,
              launched.workspaceId
            )
          : {})
      }
      if (launch.terminalPaneKey && terminalHandle) {
        launchedHandles.set(launch.terminalPaneKey, terminalHandle)
        trimBoundedCollection(launchedHandles, MAX_REMEMBERED_LAUNCHES)
      }
      return launch
    },
    {
      prepare: async () => {
        await loadChatLaunchDeps()
      }
    }
  )
  const launchTerminal: AutomationLauncher = Object.assign(
    async (request: Parameters<AutomationLauncher>[0]) => {
      const deps = terminalLaunchDeps ?? (await loadTerminalLaunchDeps())
      const { terminalHandle, ...launched } = await deps.launchAutomationTerminalAgent(runtime, {
        ...request,
        runs: store.listAutomationRuns(request.automation.id)
      })
      const launch = {
        ...launched,
        ...(await deps.automationRunSetupSkip(
          runtime,
          request.automation,
          request.target.repo,
          launched.workspaceId
        ))
      }
      if (launch.terminalPaneKey) {
        launchedHandles.set(launch.terminalPaneKey, terminalHandle)
        trimBoundedCollection(launchedHandles, MAX_REMEMBERED_LAUNCHES)
      }
      // Let the watcher retry wait timeouts until completion or its observation deadline.
      return launch
    },
    {
      prepare: async () => {
        await loadTerminalLaunchDeps()
      }
    }
  )
  return { chatDispatcher, launchTerminal, launchedHandles }
}

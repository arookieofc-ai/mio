import { workspaceMethod } from '../method-by-permission'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../shared/workspace-layout/layout-owner-switch'
import { remoteFileContentBudget } from '../files/files-remote-content-budget'
import { remoteRpcResultExceedsContentBudget } from '../../../../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import { agentHookServer } from '../../../../agent-hooks/server/agent-hook-server'
import {
  formatMioSessionAddress,
  type MioSessionAddress
} from '../../../../../shared/agent-session/identity/mio-session-address'
import {
  TerminalAgentId,
  TerminalHandle,
  TerminalInspectProcess,
  TerminalListParams,
  TerminalRead,
  TerminalReadKittyFile,
  TerminalPlaceholderImages,
  TerminalRecoverPane,
  TerminalRename,
  TerminalResolveActive,
  TerminalResolvePane,
  TerminalSetPaneTitle
} from '../../../../../shared/rpc-contract/terminal/terminal-unary-params'
import { TerminalSignal } from '../../../../../shared/rpc-contract/terminal/terminal-signal-params'

export const TERMINAL_QUERY_METHODS = [
  workspaceMethod('terminal.list', TerminalListParams, async (params, { runtime }) => {
    // Switch point: main places the swept workspace's live terminals itself, so this listing
    // names their panes and the window's sweep only reads it.
    if (MIO_LAYOUT_OWNER_IS_MAIN && params.placeUnshownLiveTerminals && params.worktree) {
      await runtime.placeUnshownLiveTerminalsOf(params.worktree)
    }
    const includePreview = params.includePreview !== false
    const result = await runtime.listTerminals(params.worktree, params.limit, {
      handles: params.handles,
      requireFreshPtyLiveness: params.requireFreshPtyLiveness,
      includeVisualLayouts: params.includeVisualLayouts,
      alternateScreenGridPreviews: includePreview
    })
    if (includePreview && !params.includeAttention) {
      return result
    }
    return {
      ...result,
      terminals: result.terminals.map(({ preview, ...terminal }) => ({
        ...terminal,
        ...(includePreview ? { preview } : {}),
        ...(params.includeAttention && terminal.ptyId
          ? { attention: runtime.getTerminalAttention(terminal.ptyId) }
          : {})
      }))
    }
  }),
  workspaceMethod('terminal.resolveActive', TerminalResolveActive, async (params, { runtime }) => ({
    handle: await runtime.resolveActiveTerminal(
      params.worktree,
      params.requireUnambiguous ? { requireUnambiguous: true } : {}
    )
  })),
  workspaceMethod('terminal.resolvePane', TerminalResolvePane, async (params, { runtime }) => ({
    terminal: runtime.resolveTerminalPane(params.paneKey, params.worktreeId)
  })),
  // The id lives with the pane's hook server, so a failed earlier commit is retried here.
  workspaceMethod(
    'terminal.agentId',
    TerminalAgentId,
    async (params, { runtime }): Promise<{ mioSessionId: MioSessionAddress | null }> => {
      // Re-read on each look: the pane may wake or sleep while the worker answers.
      const id = await agentHookServer.resolvePaneAgentId(
        params.paneKey,
        () =>
          runtime.getWorkspaceSessionForWorktree(params.worktreeId)
            ?.sleepingAgentSessionsByPaneKey?.[params.paneKey]
      )
      return { mioSessionId: id ? formatMioSessionAddress(id) : null }
    }
  ),
  workspaceMethod('terminal.recoverPane', TerminalRecoverPane, async (params, { runtime }) => ({
    terminal: await runtime.recoverTerminalPane(
      params.paneKey,
      params.worktreeId,
      params.expectedTerminal
    )
  })),
  workspaceMethod('terminal.show', TerminalHandle, async (params, { runtime }) => ({
    terminal: await runtime.showTerminal(params.terminal)
  })),
  // Read identity only: structured workers have no writable terminal, so never return terminal.show's shape.
  workspaceMethod('terminal.resolveIdentity', TerminalHandle, async (params, { runtime }) => ({
    identity: runtime.resolveTerminalIdentity(params.terminal)
  })),
  workspaceMethod('terminal.read', TerminalRead, async (params, { runtime }) => ({
    terminal: await runtime.readTerminal(params.terminal, {
      cursor: params.cursor,
      limit: params.limit,
      screen: params.screen
    })
  })),
  workspaceMethod(
    'terminal.inspectProcess',
    TerminalInspectProcess,
    async (params, { runtime }) => {
      const options = {
        ...(params.expectedIncarnationId
          ? { expectedIncarnationId: params.expectedIncarnationId }
          : {}),
        ...(params.scanChildProcesses === true ? { scanChildProcesses: true } : {})
      }
      return {
        process: await runtime.inspectTerminalProcess(
          params.terminal,
          Object.keys(options).length > 0 ? options : undefined
        )
      }
    }
  ),
  workspaceMethod('terminal.isRunningAgent', TerminalHandle, async (params, { runtime }) => ({
    isRunningAgent: await runtime.isTerminalRunningAgent(params.terminal)
  })),
  workspaceMethod('terminal.agentStatus', TerminalHandle, async (params, { runtime }) => ({
    agentStatus: await runtime.getTerminalAgentStatus(params.terminal)
  })),
  workspaceMethod('terminal.rename', TerminalRename, async (params, { runtime }) => ({
    rename: await runtime.renameTerminal(params.terminal, params.title || null)
  })),
  workspaceMethod('terminal.setPaneTitle', TerminalSetPaneTitle, async (params, { runtime }) => ({
    paneTitle: await runtime.setPaneTitle(params.terminal, params.title)
  })),
  workspaceMethod('terminal.clearBuffer', TerminalHandle, async (params, { runtime }) => ({
    clear: await runtime.clearTerminalBuffer(params.terminal)
  })),
  workspaceMethod('terminal.resetInputModes', TerminalHandle, async (params, { runtime }) => ({
    reset: await runtime.resetTerminalInputModes(params.terminal)
  })),
  workspaceMethod('terminal.signal', TerminalSignal, async (params, { runtime }) => ({
    signal: await runtime.sendTerminalSignal(params.terminal, params.signal)
  })),
  workspaceMethod(
    'terminal.placeholderImages',
    TerminalPlaceholderImages,
    async (params, { runtime, localDesktop, clientKind, requestId }) => {
      if (!localDesktop) {
        throw Object.assign(new Error('Only the local desktop can replay terminal images.'), {
          code: 'forbidden'
        })
      }
      const commands = await runtime.readPlaceholderImageCommands(
        params.terminal,
        params.imageIds,
        params.screen,
        params.paintedSeq,
        params.expectedIncarnationId
      )
      const budget = remoteFileContentBudget(clientKind, requestId)
      if (budget !== undefined && remoteRpcResultExceedsContentBudget({ commands }, budget)) {
        return { commands: [] }
      }
      return { commands }
    }
  ),
  workspaceMethod(
    'terminal.readKittyFile',
    TerminalReadKittyFile,
    async (params, { runtime, signal, clientKind, requestId }) => {
      const result = await runtime.readKittyFile(params.terminal, params, signal)
      const budget = remoteFileContentBudget(clientKind, requestId)
      if (budget !== undefined && remoteRpcResultExceedsContentBudget(result, budget)) {
        throw new Error('Kitty image file exceeds the connection reply limit')
      }
      return result
    }
  )
]
